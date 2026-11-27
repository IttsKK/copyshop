import { openUrl } from '../platform/native'
import { DESKTOP_CHECKOUT, SERVER } from './transfer'

/**
 * What copyshop costs, one time: the phone app comes with it. As Polar charges it ($19). The
 * App Store's nearest price is $19.99 (copyshop.license): to say one price everywhere, Polar's
 * goes to $19.99 too, and this with it.
 */
export const PRICE = '$19'
/** The computer added to copyshop for phone: the difference. */
export const UPGRADE_PRICE = '$9.99'

/**
 * A checkout for the computer at the difference, for someone with copyshop
 * for phone (its App Store purchase, from a linked phone's hello). The server
 * checks the purchase with Apple and makes the checkout; one per purchase.
 */
export async function upgradeCheckout(transactionId: string, signal?: AbortSignal): Promise<string> {
  let res: Response
  try {
    res = await fetch(`${SERVER}/v1/appstore/upgrade-checkout`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ transactionId }),
      signal,
    })
  } catch {
    throw new Error("Couldn't reach copyshop. Check this computer is online, then try again.")
  }
  const body = (await res.json().catch(() => ({}))) as { url?: string; error?: string }
  if (!res.ok || !body.url) throw new Error(body.error ?? `The checkout didn't open (it answered ${res.status}). Try again in a minute.`)
  return body.url
}

/** Opens the checkout in the browser: the computer at the difference when there's a phone purchase, else copyshop. */
export async function openCheckout(phonePurchase: string | null): Promise<void> {
  await openUrl(phonePurchase ? await upgradeCheckout(phonePurchase) : DESKTOP_CHECKOUT)
}
