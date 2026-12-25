"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "../context/SecureAuthContext";
import { useI18n } from "../../lib/i18n";
import StudentHome from "../components/StudentHome/StudentHome";
import routes from "../../routes";

export default function Home() {
  const { user, loading } = useAuth();
  const { t } = useI18n();
  const [mounted, setMounted] = useState(false);
  const router = useRouter();

  useEffect(() => {
    setMounted(true);
  }, []);

  // Check role from localStorage to respect user's choice
  useEffect(() => {
    if (mounted && !loading && user.isLoggedIn && user.isTutor) {
      const currentRole = localStorage.getItem("rol") || "student";
      if (currentRole === "tutor") {
        router.push(routes.TUTOR_INICIO);
      }
    }
  }, [mounted, loading, user.isLoggedIn, user.isTutor, router]);

  // Mostrar loading mientras se carga el contexto o no está montado
  if (!mounted || loading) {

    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-32 w-32 border-b-2 border-[color:var(--calico-orange)]"></div>
          <p className="mt-4 text-gray-600">{t('home.loading')}</p>
        </div>
      </div>
    );
  }

  // Si no está logueado, mostrar mensaje
  if (!user.isLoggedIn) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <h2 className="text-2xl font-bold text-gray-800 mb-4">
            {t('home.accessRestricted')}
          </h2>
          <p className="text-gray-600">
            {t('home.loginRequired')}
          </p>
        </div>
      </div>
    );
  }

  // Los tutores son redirigidos automáticamente, así que aquí solo mostramos la vista de estudiante
  return <StudentHome userName={user.name} />;
}
