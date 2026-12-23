import * as React from 'react'
import type { ComponentOverride } from '@open-mercato/shared/modules/widgets/component-registry'
import { WithPicture } from '../../../components/pictures/PictureEmptyState'
import type { PictureName } from '../../../components/pictures/names'

/** What an empty list of Open Mercato shows, by the id of the list. */
const PICTURES: Record<string, PictureName> = {
  'sales.orders': 'clipboard',
  'sales.quotes': 'papers',
  'sales.payments': 'coins',
  'customers.companies.list': 'people',
  'customers.people.list': 'people',
  'customers.deals.list': 'coins',
  'customers.todos.list': 'clipboard',
  'catalog.products.list': 'carton',
  'catalog.categories.list': 'carton',
  'catalog.prices.list': 'coins',
  'wms.config.warehouses': 'shelves',
  'wms.config.locations': 'shelves',
  'wms.config.zones': 'shelves',
  'wms.config.inventoryProfiles': 'rack',
  'wms.inventory.balances': 'shelves',
  'wms.inventory.movements': 'truck',
  'wms.inventory.reservations': 'rack',
  'wms.lots.list': 'carton',
  'wms.asns.list': 'truck',
  'wms.putaway.tasks': 'rack',
  'currencies.list': 'coins',
  'exchange-rates.list': 'coins',
}

type TableProps = { emptyState?: React.ReactNode }

/** Text alone is drawn by the list itself, so only a message with its own layout gets a picture. */
const withPicture = (picture: PictureName) => (props: TableProps): TableProps =>
  React.isValidElement(props.emptyState) ? { ...props, emptyState: React.createElement(WithPicture, { picture, children: props.emptyState }) } : props

export const componentOverrides: ComponentOverride<TableProps>[] = Object.entries(PICTURES).map(([list, picture]) => ({
  target: { componentId: `data-table:${list}` },
  priority: 10,
  metadata: { module: 'flexmatica' },
  propsTransform: withPicture(picture),
}))

export default componentOverrides
