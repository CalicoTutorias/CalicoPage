import { DM_Sans } from "next/font/google";
import "./globals.css";
// Header.css is imported here (root server layout) instead of only inside the
// Header client component. Header gates its render on `mounted`, so during SSR
// it outputs nothing and its CSS would otherwise ship with the client chunk and
// apply a tick after the header first paints — causing a one-time FOUC where the
// logo shows at its 859px intrinsic size and the header loses its layout.
// Importing it from the always-present root layout puts it in the initial
// critical CSS so it's ready before the first paint.
import "./components/Header/Header.css";
import AuthWrapper from "./context/AuthWrapper";
import CalendarConnectionHandler from "./components/CalendarConnectionHandler";
import NotificationLoader from "./components/NotificationLoader/NotificationLoader";
import SupportFAB from "./components/SupportFAB/SupportFAB";
import { NotificationProvider } from "./context/NotificationContext";
import { I18nProvider } from "../lib/i18n";

// Brand font for every page. Served from our own domain by next/font and
// consumed through --font-sans-stack (design-tokens.css).
const dmSans = DM_Sans({
  subsets: ["latin", "latin-ext"],
  style: ["normal", "italic"],
  axes: ["opsz"],
  variable: "--font-dm-sans",
  display: "swap",
});

export const metadata = {
  title: "Calico",
  description: "Proyecto de monitorías",
  icons: {
    icon: "/CalicoLogoSimple.png",
    shortcut: "/CalicoLogoSimple.png",
    apple: "/CalicoLogoSimple.png",
  },
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  // Lets the page extend under the notch / Dynamic Island and the home
  // indicator. Components that should not sit under those areas use
  // env(safe-area-inset-*) (header, bottom-nav, FAB, etc.).
  viewportFit: 'cover',
};

export default function RootLayout({ children }) {
  return (
    <html lang="es" className={dmSans.variable} suppressHydrationWarning>
      <body suppressHydrationWarning>
        <I18nProvider>
          <AuthWrapper>
            <NotificationProvider>
              <NotificationLoader />
              {children}
            </NotificationProvider>
          </AuthWrapper>
          {/* Componente seguro para manejar la conexión de Google Calendar */}
          <CalendarConnectionHandler />
          <SupportFAB />
        </I18nProvider>
      </body>
    </html>
  );
}
 
