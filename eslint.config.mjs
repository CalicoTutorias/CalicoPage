// Flat config nativo. `eslint-config-next` v16 ya exporta un array de flat
// config, así que no hace falta el puente FlatCompat de @eslint/eslintrc
// (que además rompe con eslint 9: "Converting circular structure to JSON").
import nextCoreWebVitals from 'eslint-config-next/core-web-vitals';

const eslintConfig = [
  {
    ignores: [
      '.next/**',
      'src/generated/**',   // cliente de Prisma, generado
      'coverage/**',
      'playwright-report/**',
      'test-results/**',
      'next-env.d.ts',
    ],
  },
  ...nextCoreWebVitals,

  // ── Fronteras entre capas ──────────────────────────────────────────────
  // El proyecto se reparte en tres despliegues (front, admin y API). Lo que
  // corre en el navegador solo puede traer de `src/lib` el i18n y `utils.js`
  // (el `cn` de shadcn); la lógica pura que también usa el servidor vive en
  // `src/shared`. El resto de `src/lib` es de servidor: toca Prisma, secretos,
  // S3 o Google, y no existe en los repos de front.
  {
    files: ['src/app/**/*.{js,jsx}', 'src/components/**/*.{js,jsx}'],
    ignores: ['src/app/api/**', '**/__tests__/**'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          {
            regex: '^(@/|(\\.\\./)+)lib/(?!i18n(/|$)|utils$)',
            message: 'El front solo importa @/lib/i18n, @/lib/utils y @/shared/*. El resto de src/lib es de servidor: pídelo por la API.',
          },
          {
            regex: '^(@/|(\\.\\./)+)generated/',
            message: 'El cliente de Prisma es de servidor: pídelo por la API.',
          },
        ],
      }],
    },
  },
  // ── Un solo botón ──────────────────────────────────────────────────────
  // Las acciones usan <Button> y los controles, los componentes de
  // src/components/ui (docs/PATTERNS.md, «Shared components»). Si de verdad
  // ninguno sirve, el <button> lleva encima un `eslint-disable-next-line` con el
  // motivo después de `--`.
  {
    files: ['src/app/**/*.{js,jsx}', 'src/components/**/*.{js,jsx}'],
    ignores: [
      'src/components/ui/**',
      '**/__tests__/**',
      // Pantallas de administración con botones anteriores al rediseño, que no
      // incluyó ese panel. La lista solo se acorta: no se agregan archivos.
      'src/app/home/admin/_components/MetricInfo.jsx',
      'src/app/home/admin/audit/page.jsx',
      'src/app/home/admin/courses/page.jsx',
      'src/app/home/admin/finanzas/_components/PayoutsTab.jsx',
      'src/app/home/admin/marketing/_components/CouponsView.jsx',
      'src/app/home/admin/users/_components/TutorManagement.jsx',
      'src/app/home/admin/users/_components/TutorsList.jsx',
      'src/app/home/admin/users/\\[userId\\]/page.jsx',
    ],
    rules: {
      'no-restricted-syntax': ['error', {
        selector: "JSXOpeningElement[name.name='button']",
        message: 'Usa <Button> (o el componente que corresponda) de src/components/ui. Si ninguno sirve, deja el motivo en un eslint-disable-next-line.',
      }],
    },
  },
  // `src/shared` es lógica pura que usan tanto el navegador como el servidor:
  // no puede depender de nada que no esté en esa misma carpeta.
  {
    files: ['src/shared/**/*.js'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          {
            regex: '^(@/(?!shared/)|(\\.\\./)+(lib|app|components|generated|config)/)',
            message: 'src/shared solo puede importar de src/shared (la usan navegador y servidor).',
          },
          {
            regex: '^(next|react|react-dom|@prisma|pg|jsonwebtoken|bcrypt)(/|$)',
            message: 'src/shared es lógica pura: sin Next, React ni librerías de servidor.',
          },
        ],
      }],
    },
  },
];

export default eslintConfig;
