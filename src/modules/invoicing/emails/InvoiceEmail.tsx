import React from 'react'
import { Body, Button, Container, Head, Heading, Hr, Html, Preview, Section, Tailwind, Text } from '@react-email/components'

export type InvoiceEmailCopy = { preview: string; heading: string; message: string | null; total: string; due: string; button: string; footer: string }

// Mail programs can't read the app's design tokens, so the same names are given fixed colors here.
const theme = {
  theme: {
    extend: {
      colors: { page: '#f1f5f9', card: '#ffffff', foreground: '#334155', muted: '#64748b', border: '#e2e8f0', primary: '#111827', 'on-primary': '#ffffff' },
    },
  },
}

export function InvoiceEmail({ url, copy }: { url: string; copy: InvoiceEmailCopy }) {
  return (
    <Html>
      <Tailwind config={theme}>
        <Head><title>{copy.heading}</title></Head>
        <Preview>{copy.preview}</Preview>
        <Body className="bg-page py-6 font-sans">
          <Container className="mx-auto max-w-lg rounded-xl bg-card p-8">
            <Heading className="m-0 mb-4 text-2xl font-semibold text-primary">{copy.heading}</Heading>
            {copy.message ? <Text className="m-0 mb-3 whitespace-pre-line text-base text-foreground">{copy.message}</Text> : null}
            <Text className="m-0 mb-3 text-base text-foreground">{copy.total}</Text>
            <Text className="m-0 mb-3 text-base text-foreground">{copy.due}</Text>
            <Section className="my-7">
              <Button href={url} className="inline-block rounded-lg bg-primary px-6 py-3 text-base text-on-primary no-underline">{copy.button}</Button>
            </Section>
            <Hr className="my-6 border-border" />
            <Text className="m-0 text-sm text-muted">{copy.footer}</Text>
          </Container>
        </Body>
      </Tailwind>
    </Html>
  )
}
