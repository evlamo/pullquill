import { useDevice } from './bits.tsx'

export function Phone() {
  const device = useDevice()
  const silent = <p>The videos are silent on purpose. Add a sound in the app where you post, and check that app’s music rules for promotion.</p>
  // On the phone itself there is nothing to send.
  if (device === 'phone') return silent
  return (
    <details className="phone-help">
      <summary>Getting files onto your phone</summary>
      <ul>
        <li><b>Send them straight over.</b> AirDrop between a Mac and an iPhone, or Quick Share between Windows or Android devices.</li>
        <li><b>Use a folder you already sync.</b> Save them to iCloud Drive, Google Drive or Dropbox, then open that app on your phone.</li>
        <li><b>Plug the phone in.</b> Copy the files across with the cable.</li>
      </ul>
      {silent}
    </details>
  )
}

export const bytes = (n: number): string => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)
