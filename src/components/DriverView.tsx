import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Crosshair,
  Delete,
  Flame,
  History,
  Lock,
  MapPin,
  PackageCheck,
  Power,
  Radar,
  Settings,
  ShieldAlert,
  Truck,
  User,
  Wallet,
} from 'lucide-react';
import type {
  Driver,
  Message,
  Order,
  WalletTransaction,
} from '../types/rutagas';
import type { VerifyPinResult } from '../services/dataStore';
import {
  formatCOP,
  formatDateShort,
  formatKm,
  getProgressiveRadiusKm,
  getSecondsToNextRadius,
  haversineKm,
  playDispatchAlert,
} from '../utils/geoAndCrypto';
import { LeafletMap, type MapMarkerPoint } from './LeafletMap';
import { OrderChat } from './OrderChat';
import { PWAInstallButton } from './PWAInstallButton';

interface DriverViewProps {
  drivers: Driver[];
  /**
   * STRICT BLIND PIN RULE: `orders` passed to DriverView NEVER contain `deliveryPin`.
   */
  orders: Order[];
  messages: Message[];
  walletTransactions: WalletTransaction[];
  onSetAvailability: (driverId: string, isAvailable: boolean) => void;
  onUpdateLocation: (driverId: string, lat: number, lng: number, zone?: string) => void;
  onAcceptOrder: (orderId: string, driverId: string) => Promise<{ ok: boolean; message: string }>;
  onMarkArrived: (orderId: string, driverId: string) => void;
  onVerifyPin: (orderId: string, driverId: string, pinAttempt: string) => Promise<VerifyPinResult>;
  onSendMessage: (
    orderId: string,
    senderId: string,
    senderRole: 'cliente' | 'conductor' | 'admin',
    senderName: string,
    text: string,
  ) => void;
  onExitDriverMode: () => void;
}

type DriverSection = 'ruta' | 'historial' | 'totales' | 'configuracion';

export const DriverView: React.FC<DriverViewProps> = ({
  drivers,
  orders,
  messages,
  walletTransactions,
  onSetAvailability,
  onUpdateLocation,
  onAcceptOrder,
  onMarkArrived,
  onVerifyPin,
  onSendMessage,
  onExitDriverMode,
}) => {
  const [selectedDriverId, setSelectedDriverId] = useState(drivers[0]?.id ?? '');
  const [section, setSection] = useState<DriverSection>('ruta');
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const [radiusBoostSec, setRadiusBoostSec] = useState(0);
  const [nowMs, setNowMs] = useState(Date.now());
  const [pinInput, setPinInput] = useState('');
  const [pinFeedback, setPinFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [lastDeliveredSummary, setLastDeliveredSummary] = useState<{
    orderId: string;
    productName: string;
    customerName: string;
    address: string;
    totalCollected: number;
    bonusApplied: boolean;
    walletDelta: number;
    newBalance: number;
    pointsAwarded: number;
  } | null>(null);
  const prevAlertCountRef = useRef(0);

  const driver = drivers.find((d) => d.id === selectedDriverId) ?? drivers[0];

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    if (menuOpen) document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [menuOpen]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const driverOrdersHistory = useMemo(
    () => (driver ? orders.filter((o) => o.driverId === driver.id) : []),
    [orders, driver],
  );

  const activeOrder = useMemo(
    () =>
      driverOrdersHistory.find(
        (o) => o.status === 'en_camino' || o.status === 'llego',
      ),
    [driverOrdersHistory],
  );

  const completedOrders = useMemo(
    () => driverOrdersHistory.filter((o) => o.status === 'entregado'),
    [driverOrdersHistory],
  );

  const nearbyOrders = useMemo(() => {
    if (!driver) return [];
    return orders
      .filter((o) => o.status === 'buscando_conductor')
      .map((o) => {
        const distKm = haversineKm(driver.lat, driver.lng, o.lat, o.lng);
        const radiusKm = getProgressiveRadiusKm(o.createdAt, nowMs, radiusBoostSec);
        const nextSec = getSecondsToNextRadius(o.createdAt, nowMs, radiusBoostSec);
        const inRadius = distKm <= radiusKm;
        const hasBalance = driver.walletBalance >= o.commissionAmount;
        return { order: o, distKm, radiusKm, nextSec, inRadius, hasBalance };
      })
      .sort((a, b) => a.distKm - b.distKm);
  }, [driver, orders, nowMs, radiusBoostSec]);

  const inRangeCount = nearbyOrders.filter((x) => x.inRadius).length;

  useEffect(() => {
    if (driver?.isAvailable && !activeOrder && inRangeCount > prevAlertCountRef.current) {
      playDispatchAlert();
    }
    prevAlertCountRef.current = inRangeCount;
  }, [inRangeCount, driver?.isAvailable, activeOrder]);

  const driverWalletTx = useMemo(
    () => (driver ? walletTransactions.filter((t) => t.driverId === driver.id) : []),
    [walletTransactions, driver],
  );

  if (!driver) return null;

  const isAccountBlocked = driver.accountStatus !== 'activo';

  const handleSimulateMove = () => {
    if (activeOrder) {
      const nextLat = driver.lat + (activeOrder.lat - driver.lat) * 0.55;
      const nextLng = driver.lng + (activeOrder.lng - driver.lng) * 0.55;
      onUpdateLocation(
        driver.id,
        Math.round(nextLat * 10000) / 10000,
        Math.round(nextLng * 10000) / 10000,
      );
      setActionMsg({ type: 'ok', text: 'Ubicación simulada más cerca del cliente.' });
    } else if (nearbyOrders[0]) {
      const target = nearbyOrders[0].order;
      const nextLat = driver.lat + (target.lat - driver.lat) * 0.6;
      const nextLng = driver.lng + (target.lng - driver.lng) * 0.6;
      onUpdateLocation(
        driver.id,
        Math.round(nextLat * 10000) / 10000,
        Math.round(nextLng * 10000) / 10000,
      );
      setActionMsg({ type: 'ok', text: 'Camión acercado a la zona de pedidos.' });
    }
  };

  const handleRealGps = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        onUpdateLocation(
          driver.id,
          Math.round(pos.coords.latitude * 10000) / 10000,
          Math.round(pos.coords.longitude * 10000) / 10000,
        );
        setActionMsg({ type: 'ok', text: 'GPS real actualizado.' });
      },
      () => {
        setActionMsg({ type: 'err', text: 'No se pudo obtener GPS. Usa la simulación.' });
      },
    );
  };

  const handleAccept = async (orderId: string) => {
    setAcceptingId(orderId);
    try {
      const res = await onAcceptOrder(orderId, driver.id);
      setActionMsg({ type: res.ok ? 'ok' : 'err', text: res.message });
    } finally {
      setAcceptingId(null);
    }
  };

  const handleDigit = (digit: string) => {
    setPinFeedback(null);
    setPinInput((prev) => (prev.length < 4 ? prev + digit : prev));
  };

  const handleVerifySubmit = async () => {
    if (!activeOrder || pinInput.length !== 4 || verifying) return;
    setVerifying(true);
    setPinFeedback(null);
    const snapshotOrder = activeOrder;
    try {
      const result = await onVerifyPin(activeOrder.id, driver.id, pinInput);
      if (result.ok) {
        setLastDeliveredSummary({
          orderId: snapshotOrder.id,
          productName: snapshotOrder.productName,
          customerName: snapshotOrder.customerName,
          address: snapshotOrder.address,
          totalCollected: snapshotOrder.totalToCollect,
          bonusApplied: snapshotOrder.bonusApplied,
          walletDelta: result.walletDelta ?? 0,
          newBalance: result.newBalance ?? driver.walletBalance,
          pointsAwarded: result.pointsAwarded ?? snapshotOrder.pointsReward,
        });
        setPinFeedback({ type: 'ok', text: result.message });
        setPinInput('');
        setActionMsg({ type: 'ok', text: result.message });
      } else {
        setPinFeedback({ type: 'err', text: result.message });
        setPinInput('');
      }
    } finally {
      setVerifying(false);
    }
  };

  const mapMarkers: MapMarkerPoint[] = [
    {
      id: driver.id,
      lat: driver.lat,
      lng: driver.lng,
      label: `Tú (${driver.plate})`,
      kind: 'driver_active',
    },
    ...(activeOrder
      ? [
          {
            id: activeOrder.id,
            lat: activeOrder.lat,
            lng: activeOrder.lng,
            label: 'Cliente',
            kind: 'customer' as const,
          },
        ]
      : nearbyOrders.map((n) => ({
          id: n.order.id,
          lat: n.order.lat,
          lng: n.order.lng,
          label: `${n.order.productName.replace('Cilindro de ', '')} · ${formatKm(n.distKm)}`,
          kind: 'customer' as const,
        }))),
  ];

  const activeDistKm = activeOrder
    ? haversineKm(driver.lat, driver.lng, activeOrder.lat, activeOrder.lng)
    : 0;

  return (
    <div className="min-h-screen bg-[#F4F6FA] pb-16">
      {/* Header with Dropdown Menu next to RutaGas */}
      <header className="sticky top-0 z-40 h-14 bg-[#0B1F3A] text-white border-b border-white/10">
        <div className="max-w-6xl mx-auto h-full px-3 sm:px-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 relative" ref={menuRef}>
            <div className="flex items-center gap-2 shrink-0">
              <span className="w-8 h-8 rounded-lg bg-[#F5B700] text-[#0B1F3A] flex items-center justify-center shrink-0">
                <Flame className="w-5 h-5" />
              </span>
              <span className="font-display font-extrabold text-lg tracking-tight whitespace-nowrap">
                RutaGas
              </span>
            </div>

            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              aria-expanded={menuOpen}
              className="ml-1 inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[#F5B700] text-[#0B1F3A] text-xs font-extrabold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Conductor</span>
              <ChevronDown
                className={`w-4 h-4 transition-transform ${menuOpen ? 'rotate-180' : ''}`}
              />
            </button>

            {menuOpen && (
              <div className="absolute top-12 left-0 w-64 rounded-2xl bg-white text-[#0B1F3A] shadow-2xl border border-slate-200 overflow-hidden z-[60]">
                <div className="px-4 py-3 bg-slate-50 border-b border-slate-100">
                  <p className="text-xs font-bold truncate">{driver.name}</p>
                  <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                    {driver.plate} · Saldo {formatCOP(driver.walletBalance)}
                  </p>
                </div>

                <div className="py-1.5">
                  {[
                    { id: 'ruta' as const, label: 'En ruta y pedidos', icon: Radar },
                    { id: 'historial' as const, label: 'Historial de solicitudes', icon: History },
                    { id: 'totales' as const, label: 'Total de entregas', icon: PackageCheck },
                    { id: 'configuracion' as const, label: 'Configuración', icon: Settings },
                  ].map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setSection(item.id);
                          setMenuOpen(false);
                        }}
                        className={`w-full px-4 h-11 flex items-center gap-2.5 text-sm font-semibold transition-colors cursor-pointer ${
                          section === item.id
                            ? 'bg-[#0B1F3A]/8 text-[#0B1F3A]'
                            : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <Icon className="w-4 h-4 text-[#0B1F3A] shrink-0" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="border-t border-slate-200 p-2 bg-slate-50">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onExitDriverMode();
                    }}
                    className="w-full h-11 px-3 rounded-xl bg-slate-900 text-white text-sm font-bold flex items-center justify-between gap-2 hover:bg-slate-800 cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <User className="w-4 h-4 text-[#F5B700]" />
                      <span>Volver a modo cliente</span>
                    </span>
                    <ArrowLeft className="w-4 h-4 text-[#F5B700]" />
                  </button>
                </div>
              </div>
            )}
          </div>

          <PWAInstallButton compact />
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 pt-4 sm:pt-6 space-y-5">
        {section === 'ruta' && (
          <>
            {/* Giant availability switch + Prepaid Wallet */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <button
                disabled={isAccountBlocked}
                onClick={() => onSetAvailability(driver.id, !driver.isAvailable)}
                className={`lg:col-span-7 min-h-[92px] rounded-2xl p-5 flex items-center justify-between gap-4 text-left transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                  driver.isAvailable && !isAccountBlocked
                    ? 'bg-[#0B1F3A] text-white'
                    : 'bg-white border border-slate-300 text-[#0B1F3A]'
                }`}
              >
                <div>
                  <p
                    className={`text-xs font-bold ${
                      driver.isAvailable && !isAccountBlocked ? 'text-[#F5B700]' : 'text-slate-500'
                    }`}
                  >
                    {driver.name} · Placa {driver.plate} · {driver.zone}
                  </p>
                  <p className="mt-1 text-2xl font-extrabold tracking-tight">
                    {isAccountBlocked
                      ? 'CUENTA BLOQUEADA'
                      : driver.isAvailable
                      ? 'EN RUTA (Disponible)'
                      : 'DESCONECTADO'}
                  </p>
                </div>
                <div
                  className={`w-14 h-14 rounded-2xl flex items-center justify-center shrink-0 ${
                    driver.isAvailable && !isAccountBlocked
                      ? 'bg-[#F5B700] text-[#0B1F3A]'
                      : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  <Power className="w-7 h-7" />
                </div>
              </button>

              <div className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-5 flex flex-col justify-between">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
                      <Wallet className="w-4 h-4 text-[#0B1F3A]" />
                      <span>Saldo Prepago de Comisiones</span>
                    </p>
                    <p
                      className={`mt-1 text-3xl font-extrabold font-mono tabular-nums ${
                        driver.walletBalance < 3000 ? 'text-red-600' : 'text-[#0B1F3A]'
                      }`}
                    >
                      {formatCOP(driver.walletBalance)} COP
                    </p>
                  </div>
                  <button
                    onClick={() => setSection('totales')}
                    className="text-xs font-bold text-[#0B1F3A] underline underline-offset-4 cursor-pointer whitespace-nowrap"
                  >
                    Ver totales
                  </button>
                </div>
                {driver.walletBalance < 3500 && (
                  <p className="mt-2 text-xs font-semibold text-red-600">
                    Saldo insuficiente. Solicita recarga Bancolombia para aceptar pedidos.
                  </p>
                )}
              </div>
            </section>

            {actionMsg && (
              <div
                className={`rounded-xl px-4 py-3 text-sm font-semibold flex items-center gap-2 ${
                  actionMsg.type === 'ok'
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    : 'bg-red-50 text-red-800 border border-red-200'
                }`}
              >
                {actionMsg.type === 'ok' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                )}
                <span>{actionMsg.text}</span>
              </div>
            )}

            {activeOrder ? (
              <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-7 space-y-4">
                  <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-bold text-amber-700 flex items-center gap-1.5">
                          <Lock className="w-3.5 h-3.5" />
                          <span>Pedido activo · Bloqueo anti-fuga</span>
                        </p>
                        <h2 className="mt-1 text-xl font-extrabold text-[#0B1F3A]">
                          {activeOrder.productName}
                        </h2>
                        <p className="text-sm text-slate-600 mt-0.5 flex items-center gap-1.5">
                          <MapPin className="w-4 h-4 shrink-0 text-[#0B1F3A]" />
                          <span>{activeOrder.address}</span>
                        </p>
                        {activeOrder.reference && (
                          <p className="text-xs text-slate-500 ml-5 mt-0.5">
                            {activeOrder.reference}
                          </p>
                        )}
                      </div>
                      <div className="text-right">
                        <p className="text-xs text-slate-500">Distancia</p>
                        <p className="text-xl font-extrabold font-mono text-[#0B1F3A] tabular-nums">
                          {formatKm(activeDistKm)}
                        </p>
                      </div>
                    </div>

                    {activeOrder.bonusApplied && (
                      <div className="rounded-xl bg-amber-50 border border-amber-300 p-3.5 flex items-start gap-2.5">
                        <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                        <p className="text-xs sm:text-sm font-semibold text-[#0B1F3A]">
                          PEDIDO CON BONO: Cobra {formatCOP(activeOrder.bonusDiscount)} menos al cliente. La app te reembolsará la diferencia en tu saldo prepago (+{formatCOP(activeOrder.bonusDiscount - activeOrder.commissionAmount)}).
                        </p>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                      <div>
                        <p className="text-xs text-slate-500">Cobrar al cliente</p>
                        <p className="text-2xl font-extrabold font-mono text-[#0B1F3A] tabular-nums">
                          {formatCOP(activeOrder.totalToCollect)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-xs text-slate-500">
                          {activeOrder.bonusApplied ? 'Reembolso prepago' : 'Comisión'}
                        </p>
                        <p
                          className={`text-xl font-extrabold font-mono tabular-nums ${
                            activeOrder.bonusApplied ? 'text-emerald-700' : 'text-[#0B1F3A]'
                          }`}
                        >
                          {activeOrder.bonusApplied
                            ? `+${formatCOP(activeOrder.bonusDiscount - activeOrder.commissionAmount)}`
                            : `-${formatCOP(activeOrder.commissionAmount)}`}
                        </p>
                      </div>
                    </div>

                    <div className="flex gap-2">
                      {activeOrder.status === 'en_camino' && (
                        <button
                          onClick={() => onMarkArrived(activeOrder.id, driver.id)}
                          className="flex-1 h-12 rounded-xl bg-[#0B1F3A] text-white text-sm font-bold hover:bg-[#102A4C] cursor-pointer"
                        >
                          Ya llegué al punto
                        </button>
                      )}
                      <button
                        onClick={handleSimulateMove}
                        className="h-12 px-4 rounded-xl bg-slate-100 text-[#0B1F3A] text-xs font-bold hover:bg-slate-200 cursor-pointer whitespace-nowrap"
                      >
                        Acercar GPS
                      </button>
                    </div>
                  </div>

                  <LeafletMap
                    centerLat={activeOrder.lat}
                    centerLng={activeOrder.lng}
                    markers={mapMarkers}
                    showRouteLine
                    heightClass="h-60"
                    className="rounded-2xl border border-slate-200"
                  />

                  <OrderChat
                    orderId={activeOrder.id}
                    messages={messages}
                    currentUserId={driver.id}
                    currentRole="conductor"
                    currentName={driver.name}
                    onSend={onSendMessage}
                  />
                </div>

                {/* BLIND 4-DIGIT PIN KEYPAD */}
                <div className="lg:col-span-5">
                  <div className="bg-white rounded-2xl border-2 border-[#0B1F3A] p-5 sticky top-20">
                    <p className="text-xs font-bold text-amber-700 text-center">
                      Confirmación obligatoria de entrega
                    </p>
                    <h3 className="mt-1 text-xl font-extrabold text-[#0B1F3A] text-center">
                      Pídele el código al cliente
                    </h3>
                    <p className="mt-1 text-xs text-slate-600 text-center leading-relaxed">
                      Coloca los 4 números que la aplicación le generó al cliente. Al validarlos, el pedido quedará cargado automáticamente como <strong>entregado</strong>.
                    </p>

                    <div className="mt-5 flex items-center justify-center gap-3">
                      {[0, 1, 2, 3].map((idx) => {
                        const digit = pinInput[idx];
                        return (
                          <div
                            key={idx}
                            className={`w-14 h-16 rounded-xl border-2 flex items-center justify-center font-mono text-2xl font-extrabold tabular-nums ${
                              digit
                                ? 'bg-[#0B1F3A] border-[#0B1F3A] text-[#F5B700]'
                                : 'bg-slate-50 border-slate-200 text-slate-300'
                            }`}
                          >
                            {digit ?? '•'}
                          </div>
                        );
                      })}
                    </div>

                    {activeOrder.pinLocked ? (
                      <div className="mt-4 rounded-xl bg-red-50 border border-red-200 p-3.5 text-center text-xs font-bold text-red-700">
                        Código bloqueado tras 5 intentos fallidos. Comunícate con soporte RutaGas.
                      </div>
                    ) : (
                      <>
                        <div className="mt-5 grid grid-cols-3 gap-2.5">
                          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                            <button
                              key={d}
                              type="button"
                              onClick={() => handleDigit(d)}
                              className="h-14 rounded-xl bg-slate-100 hover:bg-slate-200 active:scale-[0.97] text-xl font-extrabold font-mono text-[#0B1F3A] cursor-pointer"
                            >
                              {d}
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => setPinInput('')}
                            className="h-14 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-600 cursor-pointer"
                          >
                            Limpiar
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDigit('0')}
                            className="h-14 rounded-xl bg-slate-100 hover:bg-slate-200 active:scale-[0.97] text-xl font-extrabold font-mono text-[#0B1F3A] cursor-pointer"
                          >
                            0
                          </button>
                          <button
                            type="button"
                            aria-label="Borrar"
                            onClick={() => setPinInput((p) => p.slice(0, -1))}
                            className="h-14 rounded-xl bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-[#0B1F3A] cursor-pointer"
                          >
                            <Delete className="w-5 h-5" />
                          </button>
                        </div>

                        <button
                          disabled={pinInput.length !== 4 || verifying}
                          onClick={handleVerifySubmit}
                          className="mt-4 w-full h-14 rounded-xl bg-[#F5B700] text-[#0B1F3A] text-sm font-extrabold hover:bg-[#FACC15] disabled:opacity-45 cursor-pointer"
                        >
                          {verifying ? 'Validando...' : 'Validar Código y Finalizar'}
                        </button>
                        <p className="mt-2.5 text-center text-[11px] text-slate-500 tabular-nums">
                          Intentos restantes: {Math.max(0, 5 - activeOrder.pinAttempts)} de 5
                        </p>
                      </>
                    )}

                    {pinFeedback && (
                      <p
                        className={`mt-3 text-center text-xs font-bold ${
                          pinFeedback.type === 'ok' ? 'text-emerald-700' : 'text-red-600'
                        }`}
                      >
                        {pinFeedback.text}
                      </p>
                    )}
                  </div>
                </div>
              </section>
            ) : (
              <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {lastDeliveredSummary && (
                  <div className="lg:col-span-12 bg-emerald-900 text-white rounded-2xl p-6 space-y-4">
                    <div className="flex items-start gap-3">
                      <CheckCircle2 className="w-8 h-8 text-[#F5B700] shrink-0 mt-0.5" />
                      <div>
                        <p className="text-xs font-bold text-[#F5B700]">
                          Código PIN verificado correctamente
                        </p>
                        <h2 className="text-xl font-extrabold">
                          Pedido {lastDeliveredSummary.orderId} marcado como entregado
                        </h2>
                        <p className="text-xs text-emerald-100 mt-0.5">
                          {lastDeliveredSummary.productName} · {lastDeliveredSummary.customerName} · {lastDeliveredSummary.address}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-3 pt-3 border-t border-white/15 text-xs">
                      <div>
                        <p className="text-emerald-200">Cobrado</p>
                        <p className="text-base font-extrabold font-mono tabular-nums">
                          {formatCOP(lastDeliveredSummary.totalCollected)}
                        </p>
                      </div>
                      <div>
                        <p className="text-emerald-200">
                          {lastDeliveredSummary.bonusApplied ? 'Reembolso' : 'Comisión'}
                        </p>
                        <p className="text-base font-extrabold font-mono tabular-nums text-[#F5B700]">
                          {lastDeliveredSummary.walletDelta >= 0 ? '+' : ''}
                          {formatCOP(lastDeliveredSummary.walletDelta)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-emerald-200">Puntos cliente</p>
                        <p className="text-base font-extrabold font-mono tabular-nums">
                          +{lastDeliveredSummary.pointsAwarded} pts
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setLastDeliveredSummary(null)}
                      className="w-full h-11 rounded-xl bg-[#F5B700] text-[#0B1F3A] text-sm font-extrabold hover:bg-[#FACC15] cursor-pointer"
                    >
                      Seguir recibiendo pedidos
                    </button>
                  </div>
                )}

                <div className="lg:col-span-7 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-lg font-extrabold text-[#0B1F3A] flex items-center gap-2">
                      <Radar className="w-5 h-5" />
                      <span>Pedidos cercanos</span>
                    </h2>
                    <button
                      onClick={() => setRadiusBoostSec((s) => (s >= 65 ? 0 : s + 31))}
                      className="h-9 px-3 rounded-lg bg-slate-200/80 text-xs font-bold text-[#0B1F3A] hover:bg-slate-300/70 cursor-pointer whitespace-nowrap"
                    >
                      {radiusBoostSec >= 65 ? 'Reiniciar radio (1.5 km)' : 'Avanzar radio (+30s)'}
                    </button>
                  </div>

                  {!driver.isAvailable ? (
                    <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center">
                      <Truck className="w-10 h-10 text-slate-300 mx-auto" />
                      <p className="mt-3 text-base font-bold text-[#0B1F3A]">Estás desconectado</p>
                      <p className="text-sm text-slate-500 mt-1">
                        Activa el interruptor superior para recibir alertas cercanas.
                      </p>
                    </div>
                  ) : nearbyOrders.length === 0 ? (
                    <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center">
                      <p className="text-base font-bold text-[#0B1F3A]">Sin pedidos pendientes</p>
                      <p className="text-sm text-slate-500 mt-1">
                        Cuando un cliente solicite un cilindro aparecerá aquí.
                      </p>
                    </div>
                  ) : (
                    nearbyOrders.map(({ order, distKm, radiusKm, nextSec, inRadius, hasBalance }) => (
                      <div
                        key={order.id}
                        className={`rounded-2xl p-5 border ${
                          inRadius
                            ? 'bg-white border-[#0B1F3A] shadow-sm'
                            : 'bg-slate-50 border-slate-200 opacity-85'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <p className="text-xs font-bold text-slate-500 tabular-nums">
                              {order.id} · Radio {radiusKm.toFixed(1)} km
                              {!inRadius && nextSec > 0 ? ` · Entra en ${nextSec}s` : ''}
                            </p>
                            <h3 className="mt-1 text-lg font-extrabold text-[#0B1F3A]">
                              {order.productName}
                            </h3>
                            <p className="text-xs text-slate-600 mt-0.5">{order.address}</p>
                          </div>
                          <div className="text-right">
                            <p className="text-xs text-slate-500">Distancia</p>
                            <p className="text-2xl font-extrabold font-mono text-[#0B1F3A] tabular-nums">
                              {formatKm(distKm)}
                            </p>
                          </div>
                        </div>

                        {order.bonusApplied && (
                          <div className="mt-3 rounded-xl bg-amber-50 border border-amber-300 px-3.5 py-2.5 text-xs font-semibold text-[#0B1F3A]">
                            PEDIDO CON BONO: Cobra {formatCOP(order.bonusDiscount)} menos al cliente. La app te reembolsará +{formatCOP(order.bonusDiscount - order.commissionAmount)} en tu saldo prepago.
                          </div>
                        )}

                        <div className="mt-4 pt-3 border-t border-slate-100 grid grid-cols-3 gap-2 text-xs">
                          <div>
                            <p className="text-slate-500">Cobrar</p>
                            <p className="text-base font-extrabold font-mono text-[#0B1F3A] tabular-nums">
                              {formatCOP(order.totalToCollect)}
                            </p>
                          </div>
                          <div>
                            <p className="text-slate-500">Comisión</p>
                            <p className="text-base font-extrabold font-mono text-[#0B1F3A] tabular-nums">
                              {formatCOP(order.commissionAmount)}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="text-slate-500">Saldo</p>
                            <p
                              className={`text-sm font-bold ${
                                hasBalance ? 'text-emerald-700' : 'text-red-600'
                              }`}
                            >
                              {hasBalance ? 'Cubierto' : 'Insuficiente'}
                            </p>
                          </div>
                        </div>

                        <button
                          disabled={!inRadius || !hasBalance || isAccountBlocked || acceptingId === order.id}
                          onClick={() => handleAccept(order.id)}
                          className="mt-4 w-full h-12 rounded-xl bg-[#F5B700] text-[#0B1F3A] text-sm font-extrabold hover:bg-[#FACC15] disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed cursor-pointer"
                        >
                          {acceptingId === order.id
                            ? 'Generando PIN y asignando...'
                            : !hasBalance
                            ? `Saldo insuficiente (falta ${formatCOP(order.commissionAmount - driver.walletBalance)})`
                            : !inRadius
                            ? `Fuera de radio (${radiusKm.toFixed(1)} km)`
                            : 'Aceptar pedido y generar PIN'}
                        </button>
                      </div>
                    ))
                  )}
                </div>

                <div className="lg:col-span-5">
                  <LeafletMap
                    centerLat={driver.lat}
                    centerLng={driver.lng}
                    markers={mapMarkers}
                    heightClass="h-80 lg:h-[420px]"
                    zoom={13}
                    className="rounded-2xl border border-slate-200"
                  />
                </div>
              </section>
            )}
          </>
        )}

        {section === 'historial' && (
          <section className="max-w-3xl bg-white rounded-2xl border border-slate-200 p-5">
            <div className="flex items-center justify-between gap-2 mb-4">
              <h2 className="text-lg font-extrabold text-[#0B1F3A]">Historial de solicitudes</h2>
              <button
                onClick={() => setSection('ruta')}
                className="text-xs font-bold text-[#0B1F3A] underline cursor-pointer"
              >
                Volver a ruta
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {driverOrdersHistory.length === 0 ? (
                <p className="text-sm text-slate-500 py-8 text-center">
                  Aún no has tomado solicitudes con este vehículo.
                </p>
              ) : (
                driverOrdersHistory.map((o) => (
                  <div key={o.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#0B1F3A] truncate">{o.productName}</p>
                      <p className="text-xs text-slate-500 truncate">
                        {o.address} · {o.status} · {formatDateShort(o.createdAt)}
                      </p>
                    </div>
                    <p className="text-sm font-extrabold font-mono text-[#0B1F3A] tabular-nums shrink-0">
                      {formatCOP(o.totalToCollect)}
                    </p>
                  </div>
                ))
              )}
            </div>
          </section>
        )}

        {section === 'totales' && (
          <section className="max-w-3xl space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <p className="text-xs text-slate-500">Total de entregas</p>
                <p className="mt-1 text-2xl font-extrabold font-mono text-[#0B1F3A] tabular-nums">
                  {driver.completedDeliveries}
                </p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <p className="text-xs text-slate-500">Entregas recientes</p>
                <p className="mt-1 text-2xl font-extrabold font-mono text-[#0B1F3A] tabular-nums">
                  {completedOrders.length}
                </p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4 col-span-2 sm:col-span-1">
                <p className="text-xs text-slate-500">Saldo prepago</p>
                <p className="mt-1 text-2xl font-extrabold font-mono text-[#0B1F3A] tabular-nums">
                  {formatCOP(driver.walletBalance)}
                </p>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5">
              <h3 className="text-base font-extrabold text-[#0B1F3A] mb-3">
                Movimientos de Saldo Prepago
              </h3>
              <div className="divide-y divide-slate-100">
                {driverWalletTx.length === 0 ? (
                  <p className="text-xs text-slate-500 py-6 text-center">Sin movimientos aún.</p>
                ) : (
                  driverWalletTx.map((tx) => (
                    <div key={tx.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-[#0B1F3A]">{tx.note}</p>
                        <p className="text-slate-500 tabular-nums">{formatDateShort(tx.createdAt)}</p>
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0">
                        <p className={`font-extrabold ${tx.amount >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                          {tx.amount >= 0 ? '+' : ''}{formatCOP(tx.amount)}
                        </p>
                        <p className="text-[11px] text-slate-500">Saldo: {formatCOP(tx.balanceAfter)}</p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </section>
        )}

        {section === 'configuracion' && (
          <section className="max-w-xl bg-white rounded-2xl border border-slate-200 p-5 space-y-5">
            <h2 className="text-lg font-extrabold text-[#0B1F3A]">Configuración de Conductor</h2>

            <div className="space-y-2">
              <p className="text-xs font-bold text-slate-600">
                Vehículo activo (selector para pruebas)
              </p>
              <div className="space-y-2">
                {drivers.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => {
                      setSelectedDriverId(d.id);
                      setPinInput('');
                      setPinFeedback(null);
                    }}
                    className={`w-full p-3.5 rounded-xl border text-left flex items-center justify-between cursor-pointer ${
                      d.id === driver.id
                        ? 'border-[#0B1F3A] bg-[#0B1F3A]/5'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div>
                      <p className="text-sm font-bold text-[#0B1F3A]">{d.name}</p>
                      <p className="text-xs text-slate-500 font-mono">
                        {d.plate} · {d.zone}
                      </p>
                    </div>
                    <span className="text-xs font-mono font-extrabold text-[#0B1F3A] tabular-nums">
                      {formatCOP(d.walletBalance)}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleRealGps}
                className="inline-flex items-center gap-2 h-11 px-4 rounded-xl bg-[#0B1F3A] text-white text-xs font-bold cursor-pointer"
              >
                <Crosshair className="w-4 h-4 text-[#F5B700]" />
                <span>Actualizar GPS real</span>
              </button>
              <button
                type="button"
                onClick={handleSimulateMove}
                className="h-11 px-4 rounded-xl bg-slate-100 text-[#0B1F3A] text-xs font-bold hover:bg-slate-200 cursor-pointer"
              >
                Simular avance de ruta
              </button>
            </div>
          </section>
        )}
      </main>
    </div>
  );
};
