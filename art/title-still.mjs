// Photographs the trailhead behind the title screen, as the game draws it, into src/ui/sign/trailhead.webp. The page shows
// this while the valley loads. Run it after changing src/world/TitleStage.ts:  npx vite build && node art/title-still.mjs
import { writeFileSync } from 'node:fs';
import { cleanup, launch, sleep, waitFor } from '../tests/browser.mjs';

const OUT = 'src/ui/sign/trailhead.webp';
try {
  const { cdp, errors } = await launch();
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 2560, height: 1440, deviceScaleFactor: 1, mobile: false });
  await waitFor(() => cdp.eval(`!!window.trailhead`), 180000, 'the trailhead');
  await cdp.eval(`trailhead.bare(); document.querySelector('.title-screen').style.visibility = 'hidden'`);
  await sleep(6000);
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'webp', quality: Number(process.argv[2] ?? 62) });
  const bytes = Buffer.from(data, 'base64');
  writeFileSync(OUT, bytes);
  console.log(`${OUT}  ${(bytes.length / 1024).toFixed(0)} KB`, errors);
} finally {
  cleanup();
}
process.exit(0);