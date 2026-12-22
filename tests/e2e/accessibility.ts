import AxeBuilder from '@axe-core/playwright'
import { expect, type Page } from '@playwright/test'

export async function settled(page: Page) {
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          Array.from(document.images).filter((img) => {
            const rect = img.getBoundingClientRect()
            return (
              rect.width > 0 && rect.height > 0 && rect.top < innerHeight && rect.bottom > 0 && !img.complete
            )
          }).length,
      ),
    )
    .toBe(0)
}

export async function noOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  if (overflow > 1) {
    const details = await page.evaluate(() =>
      Array.from(document.querySelectorAll('body *'))
        .filter((el) => el.getBoundingClientRect().right > innerWidth + 1)
        .slice(0, 18)
        .map(
          (el) =>
            el.localName +
            '.' +
            el.getAttribute('class') +
            ':' +
            Math.round(el.getBoundingClientRect().right),
        ),
    )
    console.warn('Horizontal overflow at', page.viewportSize()?.width, details.join(' '))
  }
  expect.soft(overflow, page.url()).toBeLessThanOrEqual(1)
  const broken = await page.evaluate(() =>
    Array.from(document.images)
      .filter((im) => im.complete && !im.naturalWidth)
      .map((im) => im.getAttribute('src')),
  )
  expect.soft(broken, page.url()).toEqual([])
}

export async function audit(page: Page) {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  const findings = result.violations.map((issue) => ({
    id: issue.id,
    impact: issue.impact,
    description: issue.help,
    nodes: issue.nodes.slice(0, 4).map((node) => [node.target.join(' '), node.failureSummary]),
  }))
  expect.soft(findings, page.url()).toEqual([])
}
