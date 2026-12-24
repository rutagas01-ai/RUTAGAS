import React, { useState } from 'react';
import {
  ArrowRight,
  Flame,
  LogIn,
  LogOut,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Truck,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { AppRole } from '../types/rutagas';
import { IMG_HERO_TRUCK } from '../services/seedData';
import { PWAInstallButton } from './PWAInstallButton';

interface RoleSelectorProps {
  onSelectRole: (role: AppRole) => void;
  firebaseUser: User | null;
  onGoogleSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  activeOrdersCount: number;
  availableDriversCount: number;
}

export const RoleSelector: React.FC<RoleSelectorProps> = ({
  onSelectRole,
  firebaseUser,
  onGoogleSignIn,
  onSignOut,
  activeOrdersCount,
  availableDriversCount,
}) => {
  const [signingIn, setSigningIn] = useState(false);

  const handleLogin = async () => {
    setSigningIn(true);
    try {
      await onGoogleSignIn();
    } finally {
      setSigningIn(false);
    }
  };

  const roles: Array<{
    id: AppRole;
    title: string;
    subtitle: string;
    meta: string;
    cta: string;
    icon: React.ReactNode;
    accentClass: string;
  }> = [
    {
      id: 'cliente',
      title: 'Cliente',
      subtitle: 'Pide tu cilindro en 3 pasos, sigue el camión en vivo y acumula Puntos RutaGas.',
      meta: 'Cliente de prueba con 100 pts listos',
      cta: 'Entrar como Cliente',
      icon: <ShoppingBag className="w-6 h-6" />,
      accentClass: 'bg-[#F5B700] text-[#0B1F3A]',
    },
    {
      id: 'conductor',
      title: 'Conductor',
      subtitle: 'Recibe alertas por cercanía, gestiona tu saldo prepago y valida entregas con PIN.',
      meta: `${availableDriversCount} camiones en ruta · Soacha y Bogotá`,
      cta: 'Entrar como Conductor',
      icon: <Truck className="w-6 h-6" />,
      accentClass: 'bg-[#0B1F3A] text-[#F5B700]',
    },
    {
      id: 'admin',
      title: 'Administrador',
      subtitle: 'Torre de control: pedidos, códigos de soporte, recargas prepago, catálogo y bonos.',
      meta: `${activeOrdersCount} pedido${activeOrdersCount === 1 ? '' : 's'} en gestión`,
      cta: 'Abrir Torre de control',
      icon: <SlidersHorizontal className="w-6 h-6" />,
      accentClass: 'bg-slate-900 text-white',
    },
  ];

  return (
    <div className="min-h-screen bg-[#F4F6FA] flex flex-col">
      {/* Clean single-row top bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 shrink-0">
            <span className="w-8 h-8 rounded-lg bg-[#0B1F3A] flex items-center justify-center text-[#F5B700]">
              <Flame className="w-5 h-5" />
            </span>
            <span className="font-display font-extrabold text-lg tracking-tight text-[#0B1F3A] whitespace-nowrap">
              RutaGas
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <PWAInstallButton compact />
            {firebaseUser ? (
              <button
                onClick={onSignOut}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-[#0B1F3A] hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline max-w-[140px] truncate">{firebaseUser.email}</span>
                <span className="sm:hidden">Salir</span>
              </button>
            ) : (
              <button
                onClick={handleLogin}
                disabled={signingIn}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[#0B1F3A] text-white text-xs font-semibold hover:bg-[#102A4C] transition-colors whitespace-nowrap disabled:opacity-60 cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5 text-[#F5B700]" />
                <span>{signingIn ? 'Conectando...' : 'Acceder con Google'}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 lg:py-10">
        {/* Hero split: balanced 2 columns on desktop, stacked on mobile */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center">
            <p className="text-xs font-semibold text-slate-600 tracking-wide">
              Soacha y Bogotá · Gas propano a domicilio
            </p>
            <h1 className="mt-2.5 text-3xl sm:text-4xl lg:text-5xl font-extrabold text-[#0B1F3A] tracking-tight leading-[1.08]">
              El camión más cercano, en minutos.
            </h1>
            <p className="mt-4 text-base text-slate-600 leading-relaxed max-w-xl">
              Pide cilindros de 30 lb, 40 lb, 100 lb o tu kit de regulación certificado. Despacho automático por cercanía, código PIN de seguridad y Puntos RutaGas en cada entrega.
            </p>

            {/* Single clear trust seal */}
            <div className="mt-6 rounded-2xl bg-[#0B1F3A] text-white p-4 flex items-center gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-[#F5B700] text-[#0B1F3A] flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <p className="text-sm font-medium leading-snug">
                Pagas al recibir tu cilindro <span className="text-[#F5B700] font-semibold">(Efectivo o QR Bancolombia/Nequi al conductor)</span>.
              </p>
            </div>
          </div>

          <div className="lg:col-span-6 relative rounded-2xl overflow-hidden bg-[#0B1F3A] min-h-[220px] lg:min-h-[320px]">
            <img
              src={IMG_HERO_TRUCK}
              alt="Camión de reparto RutaGas con cilindros de gas propano en Bogotá"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0B1F3A]/85 via-[#0B1F3A]/20 to-transparent" />
            <div className="absolute bottom-4 left-4 right-4 text-white">
              <p className="text-xs text-[#F5B700] font-semibold">
                Cobertura activa · Ciudad Verde · San Mateo · Bosa · Kennedy
              </p>
              <p className="text-sm text-white/95 font-medium mt-0.5 tabular-nums">
                Radio progresivo 1.5 km · 3 km · 5 km · Sin pagos anticipados
              </p>
            </div>
          </div>
        </section>

        {/* Role Selector Cards */}
        <section className="mt-8 lg:mt-10">
          <div className="flex items-baseline justify-between gap-4 mb-4">
            <h2 className="text-lg sm:text-xl font-bold text-[#0B1F3A]">
              Selecciona una vista para probar RutaGas
            </h2>
            <span className="text-xs text-slate-500 hidden sm:inline">
              Sincronización instantánea entre pestañas
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {roles.map((role) => (
              <button
                key={role.id}
                onClick={() => onSelectRole(role.id)}
                className="group text-left bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 flex flex-col justify-between hover:border-[#0B1F3A] hover:shadow-md transition-all duration-150 cursor-pointer"
              >
                <div>
                  <div className={`w-12 h-12 rounded-xl flex items-center justify-center ${role.accentClass}`}>
                    {role.icon}
                  </div>
                  <h3 className="mt-4 text-xl font-extrabold text-[#0B1F3A]">
                    {role.title}
                  </h3>
                  <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                    {role.subtitle}
                  </p>
                  <p className="mt-3 text-xs font-medium text-slate-500">
                    {role.meta}
                  </p>
                </div>

                <div className="mt-5 pt-4 border-t border-slate-100 flex items-center justify-between text-sm font-bold text-[#0B1F3A]">
                  <span>{role.cta}</span>
                  <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
                </div>
              </button>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
};
