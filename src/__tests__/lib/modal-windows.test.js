/**
 * The floating help button hides while a window is open. CSS finds windows by
 * aria-modal="true" (SupportFAB.css), so each full-screen overlay needs one.
 *
 * @jest-environment node
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '../..');
const read = (file) => fs.readFileSync(file, 'utf8');
const files = ['app', 'components'].flatMap((dir) => (
  fs.readdirSync(path.join(ROOT, dir), { recursive: true }).map((f) => path.join(ROOT, dir, f))
));

// Overlays: Tailwind's `fixed inset-0`, or a class whose CSS rule is fixed and full screen.
const fullScreen = (rule) => /position:\s*fixed/.test(rule) && /(^|[\s;])(inset|top):\s*0/.test(rule) && /(^|[\s;])(inset|bottom):\s*0/.test(rule);
const overlayClasses = (css) => [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/\.([\w-]+)\s*\{([^}]*)\}/g)]
  .filter(([, , rule]) => fullScreen(rule))
  .map(([, name]) => name);

const globalClasses = files.filter((f) => f.endsWith('.css') && !f.endsWith('.module.css')).flatMap((f) => overlayClasses(read(f)));

function overlaysIn(file) {
  const code = read(file);
  const modules = [...code.matchAll(/import (\w+) from ['"](\.[^'"]+\.module\.css)['"]/g)]
    .flatMap(([, name, css]) => overlayClasses(read(path.join(path.dirname(file), css))).map((c) => `${name}\\.${c}\\b`));
  const patterns = ['\\bfixed inset-0\\b', ...globalClasses.map((c) => `className="${c}[" ]`), ...modules];
  return patterns.reduce((n, p) => n + (code.match(new RegExp(p, 'g')) || []).length, 0);
}

const withOverlay = files.filter((f) => f.endsWith('.jsx')).map((f) => [path.relative(ROOT, f), overlaysIn(f)]).filter(([, n]) => n > 0);

it('test_should_find_the_windows_of_the_app', () => {
  expect(withOverlay.length).toBeGreaterThan(20);
  expect(withOverlay.map(([f]) => f)).toEqual(expect.arrayContaining([
    'app/home/profile/_components/ProfileModal.jsx',
    'components/ui/dialog.jsx',
    'app/components/Events/EventModal.jsx',
    'app/components/SessionBookedModal/SessionBookedModal.jsx',
  ]));
});

it.each(withOverlay)('test_should_mark_the_windows_of_%s_as_modal', (file, overlays) => {
  const modals = read(path.join(ROOT, file)).match(/aria-modal="true"/g) || [];
  expect(modals.length).toBeGreaterThanOrEqual(overlays);
});
