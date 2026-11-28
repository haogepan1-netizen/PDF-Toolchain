// PDF-Toolchain: one install, everything ready. No settings page, no checkboxes.
import { provision, status, slog } from './lib/provision.js'
import { registerTools } from './lib/tools.js'

export const name = 'dsh-pdf-toolchain'
export const inject = ['tools']

export function apply(ctx) {
  slog('apply: starting provisioning + tool registration')
  // Fire-and-forget: tools await the same promise, so the first call is merely slower.
  provision().catch((err) => slog(`provision rejected: ${err.message}`))
  const dispose = registerTools(ctx)
  ctx.effect(() => () => dispose(), 'pdf-toolchain: tools')
  ctx.effect(() => () => slog('disposed'), 'pdf-toolchain: lifecycle')
  return { status }
}
