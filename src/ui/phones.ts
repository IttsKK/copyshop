import { useEffect, useState } from 'react'
import { isNative } from '../platform/native'
import { linkedPhones, onPhoneLink, phonesOnline, type LinkedPhone } from '../transfer/linkComputer'

/**
 * The phones linked to this computer, and which of them have copyshop open
 * now (their doorbells connected, transfer/linkComputer.ts): for the
 * Library's Phone section, a photo's Send to menu and sending straight.
 */
export function usePhones(): { phones: LinkedPhone[]; online: string[] } {
  const [phones, setPhones] = useState<LinkedPhone[]>([])
  const [online, setOnline] = useState<string[]>(() => phonesOnline())
  useEffect(() => {
    if (!isNative()) return
    void linkedPhones().then(setPhones, () => undefined)
    return onPhoneLink((e) => {
      if (e.kind === 'phones') setPhones(e.phones)
      else if (e.kind === 'online') setOnline(e.phones)
    })
  }, [])
  return { phones, online }
}
