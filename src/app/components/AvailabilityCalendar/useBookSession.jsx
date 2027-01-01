'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import routes from '@/routes';
import { useAuth } from '@/app/context/SecureAuthContext';
import AuthModal from '@/app/components/AuthModal/AuthModal';
import { savePendingBooking, clearPendingBooking } from '@/app/services/utils/pendingBooking';

/**
 * Opens the booking summary of a chosen hour, which checks it again. A visitor
 * without a session signs in first, here in a modal, and keeps the choice.
 *
 * @returns {{ book: (session: object) => void, buyPackage: (purchase: object) => void, authModal: import('react').ReactNode }}
 *   `session` as routes.BOOK_SESSION takes it and `purchase` as routes.PACKAGE_BUY does; render `authModal` somewhere.
 */
export function useBookSession() {
  const router = useRouter();
  const { user, loading } = useAuth();
  // Booking URL held while they sign in; truthy = modal open.
  const [pendingUrl, setPendingUrl] = useState(null);

  const book = (session) => {
    const url = routes.BOOK_SESSION({ location: 'Virtual', ...session });
    // While the session is still being read, the booking page has its own guard.
    if (!loading && !user?.isLoggedIn) {
      // Also stored, for the register → verify-email detour.
      savePendingBooking(url);
      setPendingUrl(url);
      return;
    }
    router.push(url);
  };

  // The purchase page asks to sign in by itself, and keeps all of this.
  const buyPackage = (purchase) => router.push(routes.PACKAGE_BUY(purchase));

  const authModal = (
    <AuthModal
      key={pendingUrl || 'closed'}
      isOpen={!!pendingUrl}
      bookingUrl={pendingUrl}
      onClose={() => setPendingUrl(null)}
      onAuthenticated={() => {
        setPendingUrl(null);
        // Handoff fulfilled in place: the stored copy must not linger.
        clearPendingBooking();
        router.push(pendingUrl);
      }}
    />
  );

  return { book, buyPackage, authModal };
}
