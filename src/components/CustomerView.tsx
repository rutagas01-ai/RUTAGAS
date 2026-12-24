import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  CheckCircle2,
  ChevronDown,
  Clock,
  Crosshair,
  Flame,
  Gift,
  History,
  MapPin,
  ShieldCheck,
  Sparkles,
  Truck,
  X,
} from 'lucide-react';
import type {
  Driver,
  LoyaltySettings,
  Message,
  Order,
  PointsTransaction,
  Product,
  UserProfile,
} from '../types/rutagas';
import {
  estimateMinutesFromKm,
  formatCOP,
  formatDateShort,
  formatKm,
  getProgressiveRadiusKm,
  getSecondsToNextRadius,
  haversineKm,
  SOACHA_BOGOTA_PRESETS,
} from '../utils/geoAndCrypto';
import { LeafletMap, type MapMarkerPoint } from './LeafletMap';
import { OrderChat } from './OrderChat';
import { PWAInstallButton } from './PWAInstallButton';

interface CustomerViewProps {
  customer: UserProfile;
  products: Product[];
  drivers: Driver[];
  orders: Order[];
  messages: Message[];
  pointsTransactions: PointsTransaction[];
  loyaltySettings: LoyaltySettings;
  getOrderPin: (orderId: string, customerId: string) => string | null;
  onCreateOrder: (input: {
    customerId: string;
    customerName: string;
    productId: string;
    address: string;
    reference: string;
    zone: string;
    lat: number;
    lng: number;
    useBonus: boolean;
  }) => Promise<{ order: Order } | null>;
  onCancelOrder: (
    orderId: string,
    reason: string,
    targetStatus?: 'cancelado' | 'entregado',
  ) => { ok: boolean; message: string };
  onSendMessage: (
    orderId: string,
    senderId: string,
    senderRole: 'cliente' | 'conductor' | 'admin',
    senderName: string,
    text: string,
  ) => void;
  onEnterDriverMode: () => void;
}

type CustomerSection = 'entregas' | 'historial' | 'puntos' | 'notificaciones';

export const CustomerView: React.FC<CustomerViewProps> = ({
  customer,
  products,
  drivers,
  orders,
  messages,
  pointsTransactions,
  loyaltySettings,
  getOrderPin,
  onCreateOrder,
  onCancelOrder,
  onSendMessage,
  onEnterDriverMode,
}) => {
  const [section, setSection] = useState<CustomerSection>('entregas');
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const [selectedProductId, setSelectedProductId] = useState<string>('prod-30lb');
  const [showAccessories, setShowAccessories] = useState(false);
  const [editingLocation, setEditingLocation] = useState(false);
  const [address, setAddress] = useState(
    customer.defaultAddress || SOACHA_BOGOTA_PRESETS[0].address,
  );
  const [reference, setReference] = useState(SOACHA_BOGOTA_PRESETS[0].reference);
  const [zone, setZone] = useState(SOACHA_BOGOTA_PRESETS[0].zone);
  const [coords, setCoords] = useState({
    lat: SOACHA_BOGOTA_PRESETS[0].lat,
    lng: SOACHA_BOGOTA_PRESETS[0].lng,
  });
  const [useBonus, setUseBonus] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [gpsStatus, setGpsStatus] = useState('');
  const [formError, setFormError] = useState('');
  const [focusedOrderId, setFocusedOrderId] = useState<string | null>(null);
  const [showChat, setShowChat] = useState(false);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('Cancelado por el cliente');
  const [nowMs, setNowMs] = useState(Date.now());
  const [liveBanner, setLiveBanner] = useState<{ title: string; subtitle: string; kind: 'accepted' | 'delivered' | 'cancelled' } | null>(null);
  const prevOrderStatusRef = useRef<string | null>(null);

  // Close dropdown menu on outside click
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    if (menuOpen) document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [menuOpen]);

  const myOrders = useMemo(
    () => orders.filter((o) => o.customerId === customer.uid),
    [orders, customer.uid],
  );

  const activeOrder = useMemo(() => {
    if (focusedOrderId) {
      const f = myOrders.find((o) => o.id === focusedOrderId);
      if (f) return f;
    }
    return myOrders.find(
      (o) =>
        o.status === 'buscando_conductor' ||
        o.status === 'en_camino' ||
        o.status === 'llego',
    );
  }, [focusedOrderId, myOrders]);

  useEffect(() => {
    if (activeOrder?.status !== 'buscando_conductor') return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [activeOrder?.status]);

  const activeProducts = useMemo(
    () => products.filter((p) => p.active).sort((a, b) => a.sortOrder - b.sortOrder),
    [products],
  );
  // Primary 3 cylinders shown prominently at the bottom Uber-style
  const cylinderProducts = useMemo(
    () => activeProducts.filter((p) => p.category !== 'accesorio'),
    [activeProducts],
  );
  const accessoryProducts = useMemo(
    () => activeProducts.filter((p) => p.category === 'accesorio'),
    [activeProducts],
  );

  const displayedProducts = showAccessories ? accessoryProducts : cylinderProducts;
  const selectedProduct =
    activeProducts.find((p) => p.id === selectedProductId) ?? activeProducts[0];

  const myPointsTx = useMemo(
    () => pointsTransactions.filter((t) => t.userId === customer.uid),
    [pointsTransactions, customer.uid],
  );

  // Live notifications derived from real orders & points activity
  const notifications = useMemo(() => {
    const items: Array<{
      id: string;
      title: string;
      detail: string;
      time: string;
      kind: 'pin' | 'driver' | 'points' | 'order';
    }> = [];

    myOrders.forEach((o) => {
      const pin = getOrderPin(o.id, customer.uid);
      if ((o.status === 'en_camino' || o.status === 'llego') && pin) {
        const eta = o.etaMinutes ?? estimateMinutesFromKm(o.distanceKmAtAccept ?? 1.2);
        items.push({
          id: `notif-pin-${o.id}`,
          title:
            o.status === 'llego'
              ? `Tu camión llegó · Entrega tu PIN ${pin}`
              : `${o.driverName} va en ruta · Llega en ~${eta} min`,
          detail: `Código de entrega generado: ${pin}. Dáselo al conductor al recibir tu ${o.productName}.`,
          time: o.acceptedAt || o.updatedAt,
          kind: 'pin',
        });
      } else if (o.status === 'buscando_conductor') {
        items.push({
          id: `notif-search-${o.id}`,
          title: 'Buscando camión RutaGas cercano',
          detail: `Tu pedido ${o.productName} está activo. Al aceptar un conductor se generará tu PIN aleatorio.`,
          time: o.createdAt,
          kind: 'order',
        });
      } else if (o.status === 'entregado') {
        items.push({
          id: `notif-done-${o.id}`,
          title: 'Entrega confirmada con éxito',
          detail: `${o.productName} entregado. Sumaste +${o.pointsReward} Puntos RutaGas.`,
          time: o.deliveredAt || o.updatedAt,
          kind: 'driver',
        });
      }
    });

    myPointsTx.slice(0, 5).forEach((tx) => {
      items.push({
        id: `notif-pts-${tx.id}`,
        title: tx.points >= 0 ? `+${tx.points} Puntos RutaGas` : `Bono redimido (${tx.points} pts)`,
        detail: tx.note,
        time: tx.createdAt,
        kind: 'points',
      });
    });

    return items.sort(
      (a, b) => new Date(b.time).getTime() - new Date(a.time).getTime(),
    );
  }, [myOrders, myPointsTx, getOrderPin, customer.uid]);

  const goalPoints = loyaltySettings.redemptionGoalPoints;
  const bonusValue = loyaltySettings.bonusValueCop;
  const pointValue = loyaltySettings.pointValueCop;
  const eligibleForBonus = customer.pointsBalance >= goalPoints;
  const pointsMissing = Math.max(0, goalPoints - customer.pointsBalance);
  const progressPct = Math.min(100, Math.round((customer.pointsBalance / goalPoints) * 100));

  const finalPrice = selectedProduct
    ? Math.max(0, selectedProduct.price - (useBonus && eligibleForBonus ? bonusValue : 0))
    : 0;

  const availableDrivers = useMemo(
    () => drivers.filter((d) => d.isAvailable && d.accountStatus === 'activo'),
    [drivers],
  );

  const assignedDriver = activeOrder?.driverId
    ? drivers.find((d) => d.id === activeOrder.driverId)
    : undefined;

  const driverDistKm =
    activeOrder && assignedDriver
      ? haversineKm(assignedDriver.lat, assignedDriver.lng, activeOrder.lat, activeOrder.lng)
      : activeOrder?.distanceKmAtAccept ?? 0;

  const estimatedEtaMin =
    activeOrder && (activeOrder.status === 'en_camino' || activeOrder.status === 'llego')
      ? activeOrder.status === 'llego'
        ? 0
        : estimateMinutesFromKm(driverDistKm)
      : activeOrder?.etaMinutes ?? 0;

  const orderPin =
    activeOrder ? getOrderPin(activeOrder.id, customer.uid) : null;

  // Trigger instant live notification banner when driver accepts or finishes delivery
  useEffect(() => {
    const currentStatus = activeOrder ? `${activeOrder.id}:${activeOrder.status}` : null;
    if (prevOrderStatusRef.current && currentStatus && prevOrderStatusRef.current !== currentStatus) {
      const [prevId, prevStatus] = prevOrderStatusRef.current.split(':');
      if (prevId === activeOrder?.id) {
        if (prevStatus === 'buscando_conductor' && activeOrder.status === 'en_camino') {
          setLiveBanner({
            kind: 'accepted',
            title: `¡${activeOrder.driverName} va en ruta! Llega en ~${estimatedEtaMin} min`,
            subtitle: orderPin
              ? `Tu código PIN de entrega es ${orderPin}. Dáselo al recibir tu cilindro.`
              : 'Revisa tu código PIN de entrega en la pantalla.',
          });
        } else if (activeOrder.status === 'entregado') {
          setLiveBanner({
            kind: 'delivered',
            title: '¡Pedido entregado y verificado!',
            subtitle: `PIN validado por el conductor. Se sumaron +${activeOrder.pointsReward} Puntos RutaGas.`,
          });
        }
      }
    }
    prevOrderStatusRef.current = currentStatus;
  }, [activeOrder, estimatedEtaMin, orderPin]);

  const liveRadiusKm = activeOrder
    ? getProgressiveRadiusKm(activeOrder.createdAt, nowMs)
    : 1.5;
  const nextRadiusSec = activeOrder
    ? getSecondsToNextRadius(activeOrder.createdAt, nowMs)
    : 0;

  const nearestTruckKm = useMemo(() => {
    if (!availableDrivers.length) return null;
    return Math.min(
      ...availableDrivers.map((d) => haversineKm(coords.lat, coords.lng, d.lat, d.lng)),
    );
  }, [availableDrivers, coords.lat, coords.lng]);

  // Markers for Uber-style full-screen map
  const mapMarkers: MapMarkerPoint[] = useMemo(() => {
    if (activeOrder && activeOrder.status !== 'entregado' && activeOrder.status !== 'cancelado') {
      return [
        {
          id: 'cust-order',
          lat: activeOrder.lat,
          lng: activeOrder.lng,
          label: 'Tu entrega',
          kind: 'customer',
        },
        ...(assignedDriver
          ? [
              {
                id: assignedDriver.id,
                lat: assignedDriver.lat,
                lng: assignedDriver.lng,
                label: `${assignedDriver.plate} · ${formatKm(driverDistKm)}`,
                kind: 'driver_active' as const,
              },
            ]
          : availableDrivers.map((d) => ({
              id: d.id,
              lat: d.lat,
              lng: d.lng,
              label: `${d.plate}`,
              kind: 'driver' as const,
            }))),
      ];
    }

    return [
      {
        id: 'cust-home',
        lat: coords.lat,
        lng: coords.lng,
        label: 'Tu ubicación',
        kind: 'customer',
      },
      ...availableDrivers.map((d) => {
        const km = haversineKm(coords.lat, coords.lng, d.lat, d.lng);
        return {
          id: d.id,
          lat: d.lat,
          lng: d.lng,
          label: `${formatKm(km)} · ${d.plate}`,
          kind: 'driver' as const,
        };
      }),
    ];
  }, [activeOrder, assignedDriver, availableDrivers, coords.lat, coords.lng, driverDistKm]);

  const handleUseGps = () => {
    if (!navigator.geolocation) {
      setGpsStatus('GPS no disponible. Toca el mapa o elige un barrio.');
      return;
    }
    setGpsStatus('Ubicando...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          lat: Math.round(pos.coords.latitude * 10000) / 10000,
          lng: Math.round(pos.coords.longitude * 10000) / 10000,
        });
        setGpsStatus('Ubicación GPS actualizada');
        window.setTimeout(() => setGpsStatus(''), 2500);
      },
      () => {
        setGpsStatus('Permiso denegado. Elige un sector o toca el mapa.');
      },
      { enableHighAccuracy: true, timeout: 6000 },
    );
  };

  const handleOrderNow = async () => {
    setFormError('');
    if (!selectedProduct) return;
    if (address.trim().length < 5) {
      setEditingLocation(true);
      setFormError('Escribe tu dirección exacta para enviar el camión.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await onCreateOrder({
        customerId: customer.uid,
        customerName: customer.name,
        productId: selectedProduct.id,
        address,
        reference,
        zone,
        lat: coords.lat,
        lng: coords.lng,
        useBonus: useBonus && eligibleForBonus,
      });
      if (res) {
        setFocusedOrderId(res.order.id);
        setUseBonus(false);
        setEditingLocation(false);
        setSection('entregas');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const statusText = (status: Order['status']) => {
    switch (status) {
      case 'buscando_conductor':
        return 'Buscando conductor';
      case 'en_camino':
        return 'En camino';
      case 'llego':
        return 'Llegó';
      case 'entregado':
        return 'Entregado';
      case 'cancelado':
        return 'Cancelado';
    }
  };

  const cylinderShortLabel = (p: Product) => {
    if (p.id === 'prod-30lb') return '30 lb';
    if (p.id === 'prod-40lb') return '40 lb';
    if (p.id === 'prod-100lb') return '100 lb';
    return p.weightLabel;
  };

  const hasActiveOngoing =
    activeOrder &&
    activeOrder.status !== 'entregado' &&
    activeOrder.status !== 'cancelado';

  return (
    <div className="h-[100dvh] w-full flex flex-col bg-[#F4F6FA] overflow-hidden">
      {/* Compact Header with Dropdown Menu right next to "RutaGas" */}
      <header className="relative z-40 h-14 bg-[#0B1F3A] text-white shrink-0 border-b border-white/10">
        <div className="h-full px-3 sm:px-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 relative" ref={menuRef}>
            <div className="flex items-center gap-2 shrink-0">
              <span className="w-8 h-8 rounded-lg bg-[#F5B700] text-[#0B1F3A] flex items-center justify-center shrink-0">
                <Flame className="w-5 h-5" />
              </span>
              <span className="font-display font-extrabold text-lg tracking-tight whitespace-nowrap">
                RutaGas
              </span>
            </div>

            {/* Dropdown Menu Button right next to RutaGas */}
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              aria-expanded={menuOpen}
              aria-label="Abrir menú de cliente"
              className="ml-1 inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-white/12 hover:bg-white/20 text-xs font-bold text-white whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <span>Cliente</span>
              <ChevronDown
                className={`w-4 h-4 text-[#F5B700] transition-transform ${
                  menuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {/* Dropdown Menu */}
            {menuOpen && (
              <div className="absolute top-12 left-0 w-64 rounded-2xl bg-white text-[#0B1F3A] shadow-2xl border border-slate-200 overflow-hidden z-[60]">
                <div className="px-4 py-3 bg-slate-50 border-b border-slate-100">
                  <p className="text-xs font-bold text-[#0B1F3A] truncate">
                    {customer.name}
                  </p>
                  <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                    {customer.pointsBalance} pts · {formatCOP(customer.pointsBalance * pointValue)}
                  </p>
                </div>

                <div className="py-1.5">
                  {[
                    {
                      id: 'entregas' as const,
                      label: 'Entregas',
                      icon: MapPin,
                      meta: hasActiveOngoing ? 'En curso' : '',
                    },
                    {
                      id: 'historial' as const,
                      label: 'Historial de solicitudes',
                      icon: History,
                      meta: String(myOrders.length),
                    },
                    {
                      id: 'puntos' as const,
                      label: 'Mis puntos acumulados',
                      icon: Sparkles,
                      meta: `${customer.pointsBalance} pts`,
                    },
                    {
                      id: 'notificaciones' as const,
                      label: 'Notificaciones',
                      icon: Bell,
                      meta: notifications.length > 0 ? String(notifications.length) : '',
                    },
                  ].map((item) => {
                    const Icon = item.icon;
                    const active = section === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setSection(item.id);
                          setMenuOpen(false);
                        }}
                        className={`w-full px-4 h-11 flex items-center justify-between gap-2 text-sm font-semibold transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#0B1F3A]/8 text-[#0B1F3A]'
                            : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 truncate">
                          <Icon className="w-4 h-4 text-[#0B1F3A] shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.meta && (
                          <span className="text-[11px] font-mono font-bold text-slate-500 shrink-0 tabular-nums">
                            {item.meta}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Divider + Modo conductor at the bottom */}
                <div className="border-t border-slate-200 p-2 bg-slate-50">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onEnterDriverMode();
                    }}
                    className="w-full h-11 px-3 rounded-xl bg-[#0B1F3A] text-white text-sm font-bold flex items-center justify-between gap-2 hover:bg-[#102A4C] transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <Truck className="w-4 h-4 text-[#F5B700]" />
                      <span>Modo conductor</span>
                    </span>
                    <ChevronDown className="w-4 h-4 -rotate-90 text-[#F5B700]" />
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={() => setSection('puntos')}
              className="hidden sm:inline-flex items-center h-9 px-3 rounded-xl bg-[#F5B700]/15 border border-[#F5B700]/40 text-[#F5B700] text-xs font-extrabold font-mono tabular-nums whitespace-nowrap cursor-pointer"
            >
              {customer.pointsBalance} pts
            </button>
          </div>
        </div>
      </header>

      {/* Instant Arrival / Delivery Notification Toast */}
      {liveBanner && (
        <div
          className={`relative z-40 px-4 py-3 flex items-center justify-between gap-3 ${
            liveBanner.kind === 'delivered'
              ? 'bg-emerald-800 text-white'
              : liveBanner.kind === 'cancelled'
              ? 'bg-red-700 text-white'
              : 'bg-[#F5B700] text-[#0B1F3A]'
          }`}
        >
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-extrabold leading-tight">
              {liveBanner.title}
            </p>
            <p
              className={`text-[11px] sm:text-xs mt-0.5 ${
                liveBanner.kind === 'delivered'
                  ? 'text-emerald-100'
                  : liveBanner.kind === 'cancelled'
                  ? 'text-red-100'
                  : 'text-[#0B1F3A]/85'
              }`}
            >
              {liveBanner.subtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setLiveBanner(null)}
            aria-label="Cerrar notificación"
            className="p-1.5 rounded-lg hover:bg-black/10 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* MAIN CONTENT */}
      {section === 'entregas' ? (
        <div className="relative flex-1 min-h-0 flex flex-col lg:flex-row">
          {/* LIVE FULL-SCREEN MAP */}
          <div className="relative flex-1 min-h-[38vh] lg:min-h-0">
            <LeafletMap
              centerLat={
                hasActiveOngoing && activeOrder ? activeOrder.lat : coords.lat
              }
              centerLng={
                hasActiveOngoing && activeOrder ? activeOrder.lng : coords.lng
              }
              zoom={hasActiveOngoing ? 14 : 13}
              markers={mapMarkers}
              showRouteLine={Boolean(hasActiveOngoing && assignedDriver)}
              radiusCircleMeters={
                activeOrder?.status === 'buscando_conductor'
                  ? liveRadiusKm * 1000
                  : undefined
              }
              onPickLocation={
                !hasActiveOngoing
                  ? (lat, lng) => {
                      setCoords({ lat, lng });
                      setGpsStatus(`Punto fijado: ${lat.toFixed(4)}, ${lng.toFixed(4)}`);
                    }
                  : undefined
              }
              heightClass="h-full"
              showHint={false}
            />

            {/* Floating top status line over map */}
            <div className="pointer-events-none absolute top-3 left-3 right-14 z-[400] flex items-center gap-2">
              <div className="pointer-events-auto inline-flex items-center gap-2 rounded-xl bg-white/95 backdrop-blur-md border border-slate-200 px-3 py-2 shadow-md max-w-full">
                <Truck className="w-4 h-4 text-[#0B1F3A] shrink-0" />
                <span className="text-xs font-bold text-[#0B1F3A] truncate tabular-nums">
                  {hasActiveOngoing
                    ? activeOrder?.status === 'buscando_conductor'
                      ? `Buscando camión · Radio ${liveRadiusKm.toFixed(1)} km`
                      : `${activeOrder?.driverName} (${activeOrder?.driverPlate}) · ${formatKm(driverDistKm)}`
                    : nearestTruckKm !== null
                    ? `${availableDrivers.length} carritos de gas cerca · El más próximo a ${formatKm(nearestTruckKm)}`
                    : 'Sin camiones disponibles cerca'}
                </span>
              </div>
            </div>

            {/* Floating GPS button */}
            {!hasActiveOngoing && (
              <button
                type="button"
                onClick={handleUseGps}
                aria-label="Centrar en mi ubicación GPS"
                className="absolute bottom-4 right-3 z-[400] w-11 h-11 rounded-full bg-white border border-slate-200 shadow-lg flex items-center justify-center text-[#0B1F3A] hover:bg-slate-50 cursor-pointer"
              >
                <Crosshair className="w-5 h-5" />
              </button>
            )}
          </div>

          {/* BOTTOM SHEET (mobile) / DOCKED SIDE PANEL (desktop) */}
          <aside className="relative z-30 lg:w-[440px] lg:border-l lg:border-slate-200 bg-white rounded-t-3xl lg:rounded-none shadow-[0_-8px_32px_rgba(11,31,58,0.12)] lg:shadow-none max-h-[58vh] lg:max-h-full overflow-y-auto shrink-0">
            {/* Subtle grab handle on mobile */}
            <div className="lg:hidden w-10 h-1 rounded-full bg-slate-300 mx-auto mt-2.5" />

            <div className="p-4 sm:p-5 space-y-4">
              {/* CASE A: ACTIVE ORDER TRACKING (RADAR, ACCEPTED WITH PIN, DELIVERED OR CANCELLED) */}
              {activeOrder ? (
                <div className="space-y-4">
                  {activeOrder.status === 'cancelado' && (
                    <div className="rounded-2xl bg-red-50 border border-red-200 p-5 text-center space-y-2.5">
                      <h2 className="text-lg font-extrabold text-red-700">
                        Pedido cancelado
                      </h2>
                      <p className="text-xs text-slate-700">
                        {activeOrder.cancelReason || 'Cancelado por el cliente.'}
                        {activeOrder.bonusApplied
                          ? ' Tus puntos de Bono RutaGas fueron devueltos.'
                          : ''}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setFocusedOrderId(null);
                          setCancelConfirmOpen(false);
                        }}
                        className="mt-2 h-11 px-5 rounded-xl bg-[#0B1F3A] text-white text-sm font-bold cursor-pointer"
                      >
                        Hacer un nuevo pedido
                      </button>
                    </div>
                  )}

                  {activeOrder.status === 'buscando_conductor' && (
                    <div className="rounded-2xl bg-[#0B1F3A] text-white p-5 text-center">
                      <div className="relative w-20 h-20 mx-auto flex items-center justify-center">
                        <span className="absolute inset-0 rounded-full border-2 border-[#F5B700]/70 radar-ring" />
                        <span className="absolute inset-0 rounded-full border-2 border-[#F5B700]/50 radar-ring-delayed" />
                        <div className="relative w-12 h-12 rounded-full bg-[#F5B700] text-[#0B1F3A] flex items-center justify-center">
                          <Truck className="w-6 h-6" />
                        </div>
                      </div>
                      <h2 className="mt-3 text-lg font-extrabold">
                        Buscando tu camión RutaGas...
                      </h2>
                      <p className="mt-1 text-xs text-white/80 tabular-nums">
                        Radio {liveRadiusKm.toFixed(1)} km
                        {nextRadiusSec > 0 ? ` · ampliando en ${nextRadiusSec}s` : ' · alcance máximo'}
                      </p>
                      <p className="mt-2.5 text-xs text-[#F5B700] font-semibold">
                        Cuando un conductor acepte tu pedido, se generará aquí tu código PIN de 4 dígitos.
                      </p>
                    </div>
                  )}

                  {(activeOrder.status === 'en_camino' || activeOrder.status === 'llego') && (
                    <>
                      <div className="flex items-center gap-3.5">
                        {activeOrder.driverPhotoUrl ? (
                          <img
                            src={activeOrder.driverPhotoUrl}
                            alt={activeOrder.driverName || 'Conductor'}
                            referrerPolicy="no-referrer"
                            className="w-14 h-14 rounded-2xl object-cover shrink-0 bg-slate-100"
                          />
                        ) : (
                          <div className="w-14 h-14 rounded-2xl bg-[#0B1F3A] text-[#F5B700] flex items-center justify-center font-extrabold text-lg shrink-0">
                            {(activeOrder.driverName || 'RG').slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-amber-700">
                            {activeOrder.status === 'llego'
                              ? 'El conductor llegó a tu ubicación'
                              : 'Camión en camino'}
                          </p>
                          <h3 className="text-base font-extrabold text-[#0B1F3A] truncate">
                            {activeOrder.driverName}
                          </h3>
                          <p className="text-xs font-mono text-slate-600 tabular-nums">
                            Placa {activeOrder.driverPlate} · {formatKm(driverDistKm)} ·{' '}
                            {activeOrder.status === 'llego'
                              ? 'En la puerta'
                              : `Llega en aprox. ${estimatedEtaMin} min`}
                          </p>
                        </div>
                      </div>

                      {/* Random PIN generated when driver accepted */}
                      <div className="rounded-2xl border-2 border-[#F5B700] bg-amber-50/40 p-4 text-center">
                        <p className="text-xs font-bold text-[#0B1F3A]">
                          Tu código PIN de entrega
                        </p>
                        <div className="mt-2.5 flex items-center justify-center gap-2">
                          {(orderPin ?? '----').split('').map((digit, i) => (
                            <span
                              key={i}
                              className="w-12 h-14 rounded-xl bg-[#0B1F3A] text-[#F5B700] font-mono text-2xl font-extrabold flex items-center justify-center tabular-nums"
                            >
                              {digit}
                            </span>
                          ))}
                        </div>
                        <p className="mt-2.5 text-xs text-slate-700 leading-snug">
                          Dáselo al conductor al recibir tu cilindro para confirmar la entrega y sumar tus Puntos RutaGas.
                        </p>
                      </div>
                    </>
                  )}

                  {activeOrder.status === 'entregado' && (
                    <div className="rounded-2xl bg-emerald-900 text-white p-5 text-center">
                      <CheckCircle2 className="w-10 h-10 text-[#F5B700] mx-auto" />
                      <h2 className="mt-2 text-lg font-extrabold">
                        ¡Entrega verificada con PIN!
                      </h2>
                      <p className="mt-1 text-xs text-emerald-100">
                        Sumaste +{activeOrder.pointsReward} Puntos RutaGas a tu cuenta.
                      </p>
                      <button
                        type="button"
                        onClick={() => setFocusedOrderId(null)}
                        className="mt-4 h-11 px-5 rounded-xl bg-[#F5B700] text-[#0B1F3A] text-sm font-extrabold cursor-pointer"
                      >
                        Pedir otro cilindro
                      </button>
                    </div>
                  )}

                  {/* Order details, chat toggle & Cancel button at bottom */}
                  {activeOrder.status !== 'entregado' && activeOrder.status !== 'cancelado' && (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between text-xs text-slate-600 pt-2 border-t border-slate-100">
                        <span>{activeOrder.productName}</span>
                        <span className="font-mono font-extrabold text-sm text-[#0B1F3A] tabular-nums">
                          {formatCOP(activeOrder.totalToCollect)} contra entrega
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowChat((v) => !v)}
                        className="w-full h-10 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-[#0B1F3A] cursor-pointer"
                      >
                        {showChat ? 'Ocultar chat del pedido' : 'Abrir chat privado con el conductor'}
                      </button>
                      {showChat && (
                        <OrderChat
                          orderId={activeOrder.id}
                          messages={messages}
                          currentUserId={customer.uid}
                          currentRole="cliente"
                          currentName={customer.name}
                          onSend={onSendMessage}
                        />
                      )}

                      {/* Cancel Order Button at the bottom */}
                      <button
                        type="button"
                        onClick={() => setCancelConfirmOpen(true)}
                        className="w-full h-12 rounded-xl border-2 border-red-200 bg-white text-red-700 text-sm font-extrabold hover:bg-red-50 transition-colors cursor-pointer"
                      >
                        Cancelar pedido
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                /* CASE B: UBER-STYLE QUICK ORDER BOTTOM SHEET (30, 40, 100 lb) */
                <>
                  {/* Compact location bar */}
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
                    <button
                      type="button"
                      onClick={() => setEditingLocation((v) => !v)}
                      className="flex items-center gap-2.5 min-w-0 text-left flex-1 cursor-pointer"
                    >
                      <span className="w-9 h-9 rounded-xl bg-[#0B1F3A] text-[#F5B700] flex items-center justify-center shrink-0">
                        <MapPin className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold text-slate-500">
                          Entregar en {zone}
                        </p>
                        <p className="text-sm font-bold text-[#0B1F3A] truncate">
                          {address}
                        </p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingLocation((v) => !v)}
                      className="h-8 px-2.5 rounded-lg bg-slate-100 text-xs font-bold text-[#0B1F3A] shrink-0 cursor-pointer"
                    >
                      {editingLocation ? 'Listo' : 'Cambiar'}
                    </button>
                  </div>

                  {gpsStatus && (
                    <p className="text-xs font-medium text-emerald-700">{gpsStatus}</p>
                  )}

                  {editingLocation && (
                    <div className="space-y-2.5 rounded-2xl bg-slate-50 p-3 border border-slate-200">
                      <div className="flex gap-1.5 overflow-x-auto pb-1">
                        {SOACHA_BOGOTA_PRESETS.map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => {
                              setCoords({ lat: preset.lat, lng: preset.lng });
                              setAddress(preset.address);
                              setReference(preset.reference);
                              setZone(preset.zone);
                            }}
                            className={`h-8 px-2.5 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer ${
                              zone === preset.zone
                                ? 'bg-[#0B1F3A] text-white'
                                : 'bg-white border border-slate-200 text-slate-700'
                            }`}
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                      <input
                        type="text"
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        placeholder="Dirección exacta"
                        className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs text-[#0B1F3A]"
                      />
                      <input
                        type="text"
                        value={reference}
                        onChange={(e) => setReference(e.target.value)}
                        placeholder="Apto, torre o referencia"
                        className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs text-[#0B1F3A]"
                      />
                    </div>
                  )}

                  {/* Title + switch between 3 cylinders & accessory combo */}
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-extrabold text-[#0B1F3A]">
                      {showAccessories ? 'Accesorios certificados' : 'Elige tu cilindro'}
                    </h2>
                    <button
                      type="button"
                      onClick={() => setShowAccessories((v) => !v)}
                      className="text-xs font-bold text-[#0B1F3A] underline underline-offset-4 cursor-pointer whitespace-nowrap"
                    >
                      {showAccessories ? 'Ver 30, 40 y 100 lb' : '¿Regulador y manguera?'}
                    </button>
                  </div>

                  {/* Primary 3 Cylinders Grid: 30 lb, 40 lb, 100 lb */}
                  <div
                    className={`grid gap-2.5 ${
                      showAccessories ? 'grid-cols-1' : 'grid-cols-3'
                    }`}
                  >
                    {displayedProducts.map((p) => {
                      const active = selectedProduct?.id === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setSelectedProductId(p.id)}
                          className={`rounded-2xl p-2.5 text-center border-2 transition-all cursor-pointer flex flex-col items-center ${
                            active
                              ? 'border-[#0B1F3A] bg-[#0B1F3A]/[0.04]'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <div
                            className={`w-full overflow-hidden rounded-xl bg-[#EFF2F6] ${
                              showAccessories ? 'h-24' : 'h-20'
                            }`}
                          >
                            <img
                              src={p.imageUrl}
                              alt={p.name}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <p className="mt-2 text-sm font-extrabold text-[#0B1F3A] leading-tight">
                            {cylinderShortLabel(p)}
                          </p>
                          <p className="mt-0.5 text-xs font-extrabold font-mono text-[#0B1F3A] tabular-nums">
                            {formatCOP(p.price)}
                          </p>
                          <p className="text-[10px] font-semibold text-amber-700">
                            +{p.pointsReward} pts
                          </p>
                        </button>
                      );
                    })}
                  </div>

                  {/* Bonus toggle if customer has 100+ pts */}
                  {eligibleForBonus && (
                    <button
                      type="button"
                      onClick={() => setUseBonus((v) => !v)}
                      className={`w-full rounded-xl p-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                        useBonus
                          ? 'bg-[#0B1F3A] text-white'
                          : 'bg-amber-50 border border-amber-300 text-[#0B1F3A]'
                      }`}
                    >
                      <span className="flex items-center gap-2 text-xs font-bold">
                        <Gift
                          className={`w-4 h-4 shrink-0 ${
                            useBonus ? 'text-[#F5B700]' : 'text-amber-700'
                          }`}
                        />
                        <span>
                          Usar Bono RutaGas (-{formatCOP(bonusValue)} · {goalPoints} pts)
                        </span>
                      </span>
                      <span
                        className={`w-10 h-6 rounded-full p-0.5 flex items-center shrink-0 transition-colors ${
                          useBonus ? 'bg-[#F5B700] justify-end' : 'bg-slate-300 justify-start'
                        }`}
                      >
                        <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
                      </span>
                    </button>
                  )}

                  {formError && (
                    <p className="text-xs font-semibold text-red-600">{formError}</p>
                  )}

                  {/* Big CTA */}
                  <button
                    type="button"
                    disabled={submitting || !selectedProduct}
                    onClick={handleOrderNow}
                    className="w-full h-14 rounded-2xl bg-[#F5B700] hover:bg-[#FACC15] text-[#0B1F3A] font-extrabold text-sm sm:text-base flex items-center justify-between px-5 transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    <span>
                      {submitting
                        ? 'Solicitando...'
                        : `Solicitar ${selectedProduct ? cylinderShortLabel(selectedProduct) : ''}`}
                    </span>
                    <span className="font-mono tabular-nums">
                      {formatCOP(finalPrice)}
                    </span>
                  </button>

                  <p className="text-[11px] text-slate-500 flex items-center justify-center gap-1.5 text-center">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#0B1F3A] shrink-0" />
                    <span>Pagas al recibir (Efectivo o QR Bancolombia/Nequi)</span>
                  </p>
                </>
              )}
            </div>
          </aside>
        </div>
      ) : (
        /* SUB-VIEWS OPENED FROM DROPDOWN MENU */
        <main className="flex-1 overflow-y-auto px-4 sm:px-6 py-5">
          <div className="max-w-3xl mx-auto space-y-4">
            <button
              type="button"
              onClick={() => setSection('entregas')}
              className="inline-flex items-center gap-2 text-sm font-bold text-[#0B1F3A] hover:underline cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Volver al mapa de entregas</span>
            </button>

            {section === 'historial' && (
              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <h2 className="text-lg font-extrabold text-[#0B1F3A] flex items-center gap-2">
                  <Clock className="w-5 h-5" />
                  <span>Historial de solicitudes</span>
                </h2>
                <div className="mt-4 divide-y divide-slate-100">
                  {myOrders.length === 0 ? (
                    <p className="text-sm text-slate-500 py-8 text-center">
                      Aún no tienes solicitudes registradas.
                    </p>
                  ) : (
                    myOrders.map((o) => (
                      <button
                        key={o.id}
                        type="button"
                        onClick={() => {
                          setFocusedOrderId(o.id);
                          setSection('entregas');
                        }}
                        className="w-full py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 rounded-xl px-2 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#0B1F3A] truncate">
                            {o.productName}
                          </p>
                          <p className="text-xs text-slate-500 truncate">
                            {statusText(o.status)} · {o.address} · {formatDateShort(o.createdAt)}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-sm font-extrabold font-mono text-[#0B1F3A] tabular-nums">
                            {formatCOP(o.totalToCollect)}
                          </p>
                          {o.bonusApplied && (
                            <p className="text-[11px] font-semibold text-emerald-700">
                              Bono aplicado
                            </p>
                          )}
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}

            {section === 'puntos' && (
              <div className="space-y-4">
                <div className="rounded-2xl bg-[#0B1F3A] text-white p-5">
                  <p className="text-xs font-semibold text-[#F5B700]">
                    Mis puntos acumulados · {customer.name}
                  </p>
                  <p className="mt-1 text-3xl font-extrabold font-mono tabular-nums">
                    {customer.pointsBalance} pts
                  </p>
                  <p className="text-xs text-white/80 tabular-nums">
                    Equivale a {formatCOP(customer.pointsBalance * pointValue)} COP
                  </p>
                  <div className="mt-4 h-2.5 rounded-full bg-white/15 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#F5B700]"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  <p className="mt-2 text-xs text-white/90">
                    {eligibleForBonus
                      ? `Tienes disponible tu Bono RutaGas de ${formatCOP(bonusValue)} COP.`
                      : `Te faltan ${pointsMissing} pts para tu bono de ${formatCOP(bonusValue)} COP.`}
                  </p>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-5">
                  <h3 className="text-base font-extrabold text-[#0B1F3A] mb-3">
                    Movimientos de puntos
                  </h3>
                  <div className="divide-y divide-slate-100">
                    {myPointsTx.map((tx) => (
                      <div key={tx.id} className="py-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#0B1F3A]">{tx.note}</p>
                          <p className="text-xs text-slate-500 tabular-nums">
                            {formatDateShort(tx.createdAt)}
                          </p>
                        </div>
                        <p
                          className={`text-sm font-extrabold font-mono tabular-nums shrink-0 ${
                            tx.points >= 0 ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {tx.points >= 0 ? '+' : ''}{tx.points} pts
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {section === 'notificaciones' && (
              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <h2 className="text-lg font-extrabold text-[#0B1F3A] flex items-center gap-2">
                  <Bell className="w-5 h-5" />
                  <span>Notificaciones</span>
                </h2>
                <div className="mt-4 divide-y divide-slate-100">
                  {notifications.length === 0 ? (
                    <p className="text-sm text-slate-500 py-8 text-center">
                      No tienes notificaciones todavía.
                    </p>
                  ) : (
                    notifications.map((n) => (
                      <div key={n.id} className="py-3.5 flex items-start justify-between gap-3">
                        <div>
                          <p className="text-sm font-bold text-[#0B1F3A]">{n.title}</p>
                          <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                            {n.detail}
                          </p>
                        </div>
                        <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                          {formatDateShort(n.time)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </main>
      )}

      {/* Confirm Cancel Order Modal */}
      {cancelConfirmOpen && activeOrder && (
        <div className="fixed inset-0 z-[100] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white rounded-2xl p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-extrabold text-[#0B1F3A]">
                  Confirmar cancelación de pedido cliente
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  ¿Seguro que deseas cancelar tu {activeOrder.productName}?
                  {activeOrder.bonusApplied
                    ? ' Se te devolverán tus puntos del Bono RutaGas.'
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCancelConfirmOpen(false)}
                aria-label="Cerrar"
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {[
                'Cancelado por el cliente',
                'Ya no necesito el cilindro',
                'Me equivoqué de dirección',
              ].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setCancelReason(preset)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    cancelReason === preset
                      ? 'bg-[#0B1F3A] text-white'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  const res = onCancelOrder(
                    activeOrder.id,
                    cancelReason || 'Cancelado por el cliente',
                    'cancelado',
                  );
                  if (res.ok) {
                    setCancelConfirmOpen(false);
                    setShowChat(false);
                    setLiveBanner({
                      kind: 'cancelled',
                      title: 'Confirmación: pedido cancelado',
                      subtitle: 'Tu solicitud fue cancelada correctamente.',
                    });
                  }
                }}
                className="w-full h-12 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-extrabold cursor-pointer"
              >
                Confirmar cancelación de pedido cliente
              </button>
              <button
                type="button"
                onClick={() => setCancelConfirmOpen(false)}
                className="w-full h-11 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0B1F3A] text-sm font-bold cursor-pointer"
              >
                Mantener mi pedido
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
