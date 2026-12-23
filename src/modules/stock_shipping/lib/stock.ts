import type { EntityManager } from '@mikro-orm/postgresql'
import type { CommandBus, CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { InventoryBalance, InventoryMovement, InventoryReservation } from '@open-mercato/core/modules/wms/data/entities'
import { isBalanceLocationReservable, isLotEligible } from '@open-mercato/core/modules/wms/lib/inventoryPolicy'
import { resolvePrimaryWarehouseId, sortWarehouseAvailabilityForReservation } from '@open-mercato/core/modules/wms/lib/primaryWarehousePolicy'
import { loadExplicitWarehouseIdForOrder } from '@open-mercato/core/modules/wms/lib/salesOrderWarehouseAssignment'
import { isMore, round, roundReference, toNumber, type BucketQuantity } from './rules'
import type { Resolver, Scope } from './sales'

const ROUNDS_PER_READ = 50

const idOf = (relation: unknown): string | null =>
  typeof relation === 'string' ? relation : ((relation as { id?: string } | null | undefined)?.id ?? null)

/** All stock changes go through the warehouse module's own commands, so its rules, alerts and history apply. */
export function run<TResult>(ctx: Resolver, scope: Scope, command: string, input: Record<string, unknown>): Promise<TResult> {
  const commandCtx: CommandRuntimeContext = {
    container: { resolve: ctx.resolve } as CommandRuntimeContext['container'],
    auth: null,
    organizationScope: null,
    selectedOrganizationId: scope.organizationId,
    organizationIds: [scope.organizationId],
  }
  return ctx.resolve<CommandBus>('commandBus')
    .execute(command, { input: { ...scope, ...input }, ctx: commandCtx })
    .then((response) => response.result as TResult)
}

export function adjust(
  ctx: Resolver,
  scope: Scope,
  change: BucketQuantity & { variantId: string; referenceId: string; performedBy: string; reason: string; metadata: Record<string, unknown> },
  referenceType: 'so' | 'po' = 'so',
) {
  return run(ctx, scope, 'wms.inventory.adjust', {
    warehouseId: change.warehouseId,
    locationId: change.locationId,
    lotId: change.lotId ?? undefined,
    serialNumber: change.serialNumber ?? undefined,
    catalogVariantId: change.variantId,
    delta: change.quantity,
    reason: change.reason,
    referenceType,
    referenceId: change.referenceId,
    performedBy: change.performedBy,
    metadata: change.metadata,
  })
}

export function release(ctx: Resolver, scope: Scope, reservationId: string, reason: string) {
  return run(ctx, scope, 'wms.inventory.release', { reservationId, reason })
}

export async function loadHolds(em: EntityManager, orderId: string, scope: Scope, variantId?: string) {
  return findWithDecryption(
    em.fork(),
    InventoryReservation,
    { ...scope, sourceType: 'order', sourceId: orderId, status: 'active', deletedAt: null, ...(variantId ? { catalogVariantId: variantId } : {}) },
    { orderBy: { createdAt: 'asc' } },
    scope,
  )
}

/** For a deleted order, when only the tenant is known. Each hold says which company it belongs to. */
export async function loadHoldsOfOrder(em: EntityManager, orderId: string, tenantId: string) {
  return findWithDecryption(
    em.fork(),
    InventoryReservation,
    { tenantId, sourceType: 'order', sourceId: orderId, status: 'active', deletedAt: null },
    {},
    { tenantId, organizationId: null },
  )
}

export function heldQuantity(holds: InventoryReservation[], variantId: string): number {
  return round(holds.filter((hold) => hold.catalogVariantId === variantId).reduce((total, hold) => total + toNumber(hold.quantity), 0))
}

export function holdBuckets(holds: InventoryReservation[]): BucketQuantity[] {
  return holds.flatMap((hold) => {
    const buckets = (hold.metadata as { allocatedBuckets?: Array<Omit<BucketQuantity, 'warehouseId'>> } | null)?.allocatedBuckets ?? []
    return buckets.map((bucket) => ({
      warehouseId: idOf(hold.warehouse) as string,
      locationId: bucket.locationId,
      lotId: bucket.lotId ?? null,
      serialNumber: bucket.serialNumber ?? null,
      quantity: toNumber(bucket.quantity),
    }))
  })
}

export async function wasEverHeld(em: EntityManager, orderId: string, scope: Scope): Promise<boolean> {
  return (await em.fork().count(InventoryReservation, { ...scope, sourceType: 'order', sourceId: orderId })) > 0
}

/** Free stock per warehouse, best warehouse for this order first. Null means the product is not tracked in stock. */
export async function freeStock(em: EntityManager, orderId: string, variantId: string, scope: Scope) {
  const fork = em.fork()
  const balances = await findWithDecryption(
    fork,
    InventoryBalance,
    { ...scope, catalogVariantId: variantId, deletedAt: null },
    { populate: ['location', 'lot'] },
    scope,
  )
  if (!balances.length) return null
  const assigned = await loadExplicitWarehouseIdForOrder(fork, orderId, scope)
  const primary = assigned ?? (await resolvePrimaryWarehouseId(fork, scope))
  const byWarehouse = new Map<string, number>()
  for (const balance of balances) {
    const warehouseId = idOf(balance.warehouse)
    if (!warehouseId || (assigned && warehouseId !== assigned)) continue
    if (!isBalanceLocationReservable(balance) || !isLotEligible(balance.lot)) continue
    const free = toNumber(balance.quantityOnHand) - toNumber(balance.quantityReserved) - toNumber(balance.quantityAllocated)
    if (isMore(free, 0)) byWarehouse.set(warehouseId, round((byWarehouse.get(warehouseId) ?? 0) + free))
  }
  return sortWarehouseAvailabilityForReservation(
    [...byWarehouse].map(([warehouseId, available]) => ({ warehouseId, available })),
    primary,
  )
}

/** Holds up to `quantity` more of a product for an order, as far as free stock goes. */
export async function hold(ctx: Resolver, em: EntityManager, orderId: string, variantId: string, quantity: number, scope: Scope) {
  let left = quantity
  for (const { warehouseId, available } of (await freeStock(em, orderId, variantId, scope)) ?? []) {
    if (!isMore(left, 0)) return
    const amount = round(Math.min(left, available))
    const reserve = (total: number) => run(ctx, scope, 'wms.inventory.reserve', {
      warehouseId,
      catalogVariantId: variantId,
      quantity: total,
      sourceType: 'order',
      sourceId: orderId,
      metadata: { automation: 'stock_shipping', orderId, catalogVariantId: variantId },
    })
    // The warehouse module takes a second hold with the same quantity for a repeat of the first and holds nothing.
    // So holds of this size become one bigger hold.
    const holds = (await loadHolds(em, orderId, scope, variantId)).filter((entry) => idOf(entry.warehouse) === warehouseId)
    const same: InventoryReservation[] = []
    let total = amount
    for (let twin = holds.find((entry) => toNumber(entry.quantity) === total); twin; twin = holds.find((entry) => !same.includes(entry) && toNumber(entry.quantity) === total)) {
      same.push(twin)
      total = round(total + toNumber(twin.quantity))
    }
    for (const entry of same) await release(ctx, scope, entry.id, 'Joined with goods that came in later')
    try {
      await reserve(total)
    } catch (err) {
      if (same.length) await reserve(round(total - amount))
      throw err
    }
    left = round(left - amount)
  }
}

export type ShipmentHistory = {
  nextRound: number
  entries: Array<BucketQuantity & { variantId: string }>
}

/** Every stock change saved for a shipment, return or receipt. Works after the record itself is deleted. */
export async function loadHistory(em: EntityManager, shipmentId: string, scope: Scope, referenceType: 'so' | 'po' = 'so'): Promise<ShipmentHistory> {
  const entries: ShipmentHistory['entries'] = []
  let nextRound = 0
  for (let start = 0; ; start += ROUNDS_PER_READ) {
    const references = Array.from({ length: ROUNDS_PER_READ }, (_, index) => roundReference(shipmentId, start + index))
    const movements = await findWithDecryption(
      em.fork(),
      InventoryMovement,
      { ...scope, referenceType, referenceId: { $in: references }, deletedAt: null },
      { orderBy: { createdAt: 'desc' } },
      scope,
    )
    for (const movement of movements) {
      nextRound = Math.max(nextRound, start + references.indexOf(movement.referenceId) + 1)
      entries.push({
        variantId: movement.catalogVariantId,
        warehouseId: idOf(movement.warehouse) as string,
        locationId: idOf(movement.locationTo) as string,
        lotId: idOf(movement.lot),
        serialNumber: movement.serialNumber ?? null,
        quantity: toNumber(movement.quantity),
      })
    }
    if (nextRound < start + ROUNDS_PER_READ) return { nextRound, entries }
  }
}
