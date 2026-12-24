import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  CloudUpload,
  Flame,
  KeyRound,
  LogIn,
  LogOut,
  Package,
  Plus,
  RotateCcw,
  Settings,
  Truck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type {
  Driver,
  DriverAccountStatus,
  LoyaltySettings,
  Order,
  OrderStatus,
  PointsTransaction,
  Product,
  UserProfile,
  WalletTransaction,
} from '../types/rutagas';
import { formatCOP, formatDateShort } from '../utils/geoAndCrypto';
import { PWAInstallButton } from './PWAInstallButton';

interface AdminViewProps {
  firebaseUser: User | null;
  cloudSynced: boolean;
  users: UserProfile[];
  orders: Order[];
  products: Product[];
  drivers: Driver[];
  walletTransactions: WalletTransaction[];
  pointsTransactions: PointsTransaction[];
  loyaltySettings: LoyaltySettings;
  getOrderPinForAdmin: (orderId: string) => string | null;
  onCancelOrCloseOrder: (orderId: string, reason: string, targetStatus?: OrderStatus) => { ok: boolean; message: string };
  onUpdateProduct: (
    productId: string,
    patch: Partial<Pick<Product, 'name' | 'subtitle' | 'price' | 'commission' | 'pointsReward' | 'reserveAmount' | 'active'>>,
  ) => void;
  onSetDriverStatus: (driverId: string, status: DriverAccountStatus) => void;
  onRechargeDriver: (driverId: string, amount: number, note: string) => { ok: boolean; message: string };
  onUpdateLoyaltySettings: (patch: Partial<Omit<LoyaltySettings, 'id' | 'updatedAt'>>) => void;
  onSeedCloud: () => Promise<{ ok: boolean; message: string }>;
  onResetDemo: () => void;
  onGoogleSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onSwitchRole: () => void;
}

type AdminSection = 'pedidos' | 'conductores' | 'usuarios' | 'productos' | 'fidelizacion';
type OrderFilter = 'todos' | OrderStatus;

export const AdminView: React.FC<AdminViewProps> = ({
  firebaseUser,
  cloudSynced,
  users,
  orders,
  products,
  drivers,
  walletTransactions,
  pointsTransactions,
  loyaltySettings,
  getOrderPinForAdmin,
  onCancelOrCloseOrder,
  onUpdateProduct,
  onSetDriverStatus,
  onRechargeDriver,
  onUpdateLoyaltySettings,
  onSeedCloud,
  onResetDemo,
  onGoogleSignIn,
  onSignOut,
  onSwitchRole,
}) => {
  const [section, setSection] = useState<AdminSection>('pedidos');
  const [orderFilter, setOrderFilter] = useState<OrderFilter>('todos');
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Cancel / Manual close modal
  const [modalOrder, setModalOrder] = useState<Order | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [manualStatus, setManualStatus] = useState<OrderStatus>('cancelado');

  // Recharge driver modal
  const [rechargeDriver, setRechargeDriver] = useState<Driver | null>(null);
  const [rechargeAmount, setRechargeAmount] = useState('50000');
  const [rechargeNote, setRechargeNote] = useState('Recarga Bancolombia confirmada');

  // Product editing draft state
  const [editingProdId, setEditingProdId] = useState<string | null>(null);
  const [prodDraft, setProdDraft] = useState({
    name: '',
    price: '',
    commission: '',
    pointsReward: '',
    reserveAmount: '',
  });

  // Loyalty form draft
  const [loyaltyDraft, setLoyaltyDraft] = useState({
    welcomeBonusPoints: String(loyaltySettings.welcomeBonusPoints),
    redemptionGoalPoints: String(loyaltySettings.redemptionGoalPoints),
    bonusValueCop: String(loyaltySettings.bonusValueCop),
    pointValueCop: String(loyaltySettings.pointValueCop),
  });

  const showToast = (type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => setToast(null), 3500);
  };

  // Loyalty & control KPIs
  const kpis = useMemo(() => {
    const totalPointsIssued = pointsTransactions
      .filter((t) => t.points > 0)
      .reduce((sum, t) => sum + t.points, 0);
    const totalReserveCop = orders
      .filter((o) => o.status === 'entregado')
      .reduce((sum, o) => sum + o.reserveAmount, 0);
    const bonusesRedeemedCount = orders.filter(
      (o) => o.bonusApplied && o.status !== 'cancelado',
    ).length;
    const searchingCount = orders.filter((o) => o.status === 'buscando_conductor').length;
    const onRouteCount = orders.filter(
      (o) => o.status === 'en_camino' || o.status === 'llego',
    ).length;
    return {
      totalPointsIssued,
      totalReserveCop,
      bonusesRedeemedCount,
      searchingCount,
      onRouteCount,
    };
  }, [orders, pointsTransactions]);

  const filteredOrders = useMemo(
    () =>
      orderFilter === 'todos'
        ? orders
        : orders.filter((o) => o.status === orderFilter),
    [orders, orderFilter],
  );

  const openEditProduct = (p: Product) => {
    setEditingProdId(p.id);
    setProdDraft({
      name: p.name,
      price: String(p.price),
      commission: String(p.commission),
      pointsReward: String(p.pointsReward),
      reserveAmount: String(p.reserveAmount),
    });
  };

  const saveProduct = (id: string) => {
    const price = parseInt(prodDraft.price, 10);
    const commission = parseInt(prodDraft.commission, 10);
    const pointsReward = parseInt(prodDraft.pointsReward, 10);
    const reserveAmount = parseInt(prodDraft.reserveAmount, 10);
    if (!prodDraft.name.trim() || Number.isNaN(price) || price <= 0) {
      showToast('err', 'Revisa el nombre y precio válido en COP.');
      return;
    }
    onUpdateProduct(id, {
      name: prodDraft.name.trim(),
      price,
      commission: Number.isNaN(commission) ? 0 : commission,
      pointsReward: Number.isNaN(pointsReward) ? 0 : pointsReward,
      reserveAmount: Number.isNaN(reserveAmount) ? 0 : reserveAmount,
    });
    setEditingProdId(null);
    showToast('ok', 'Producto actualizado en el catálogo.');
  };

  const statusLabel = (st: OrderStatus) => {
    switch (st) {
      case 'buscando_conductor':
        return 'Buscando';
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

  const statusColor = (st: OrderStatus) => {
    switch (st) {
      case 'buscando_conductor':
        return 'text-amber-700';
      case 'en_camino':
      case 'llego':
        return 'text-blue-700';
      case 'entregado':
        return 'text-emerald-700';
      case 'cancelado':
        return 'text-red-600';
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F6FA] pb-14">
      <header className="sticky top-0 z-30 bg-[#0B1F3A] text-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <button
            onClick={onSwitchRole}
            className="inline-flex items-center gap-2 text-sm font-semibold text-white/90 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 text-[#F5B700]" />
            <span>App cliente</span>
          </button>

          <div className="flex items-center gap-2">
            <Flame className="w-4 h-4 text-[#F5B700]" />
            <span className="font-display font-extrabold text-base tracking-tight whitespace-nowrap">
              Torre de control RutaGas
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton compact />
            {firebaseUser ? (
              <button
                onClick={onSignOut}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-white/10 text-xs font-semibold text-white hover:bg-white/20 cursor-pointer whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden md:inline max-w-[140px] truncate">{firebaseUser.email}</span>
              </button>
            ) : (
              <button
                onClick={onGoogleSignIn}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[#F5B700] text-[#0B1F3A] text-xs font-extrabold hover:bg-[#FACC15] cursor-pointer whitespace-nowrap"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Acceder</span>
              </button>
            )}
            <button
              onClick={() => {
                onResetDemo();
                showToast('ok', 'Datos de prueba restaurados a estado inicial.');
              }}
              className="hidden sm:inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-white/10 text-xs font-semibold text-white hover:bg-white/20 cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restaurar</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 space-y-5">
        {toast && (
          <div
            className={`rounded-xl px-4 py-3 text-sm font-semibold flex items-center gap-2 ${
              toast.type === 'ok'
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                : 'bg-red-50 text-red-800 border border-red-200'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{toast.text}</span>
          </div>
        )}

        {/* KPI Strip */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <p className="text-xs font-semibold text-slate-500">Pedidos en curso</p>
            <p className="mt-1 text-2xl sm:text-3xl font-extrabold font-mono text-[#0B1F3A] tabular-nums">
              {kpis.searchingCount + kpis.onRouteCount}
            </p>
            <p className="mt-1 text-xs text-slate-500 tabular-nums">
              {kpis.searchingCount} buscando · {kpis.onRouteCount} en ruta
            </p>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <p className="text-xs font-semibold text-slate-500">Puntos emitidos</p>
            <p className="mt-1 text-2xl sm:text-3xl font-extrabold font-mono text-[#0B1F3A] tabular-nums">
              {kpis.totalPointsIssued} pts
            </p>
            <p className="mt-1 text-xs text-slate-500 tabular-nums">
              Equiv. {formatCOP(kpis.totalPointsIssued * loyaltySettings.pointValueCop)} COP
            </p>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <p className="text-xs font-semibold text-slate-500">Reserva acumulada</p>
            <p className="mt-1 text-2xl sm:text-3xl font-extrabold font-mono text-[#0B1F3A] tabular-nums">
              {formatCOP(kpis.totalReserveCop)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              $1.000 hogar / $2.000 100 lb
            </p>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <p className="text-xs font-semibold text-slate-500">Bonos redimidos</p>
            <p className="mt-1 text-2xl sm:text-3xl font-extrabold font-mono text-[#0B1F3A] tabular-nums">
              {kpis.bonusesRedeemedCount}
            </p>
            <p className="mt-1 text-xs text-slate-500 tabular-nums">
              {formatCOP(kpis.bonusesRedeemedCount * loyaltySettings.bonusValueCop)} en descuentos
            </p>
          </div>
        </section>

        {/* Section Tabs */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 overflow-x-auto">
            {[
              { id: 'pedidos' as const, label: 'Pedidos en vivo', icon: KeyRound },
              { id: 'conductores' as const, label: 'Conductores', icon: Truck },
              { id: 'usuarios' as const, label: 'Usuarios', icon: Users },
              { id: 'productos' as const, label: 'Catálogo (4)', icon: Package },
              { id: 'fidelizacion' as const, label: 'Fidelización', icon: Settings },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  onClick={() => setSection(item.id)}
                  className={`inline-flex items-center gap-1.5 h-10 px-3.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    section === item.id
                      ? 'bg-[#0B1F3A] text-white'
                      : 'text-slate-700 hover:text-[#0B1F3A]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          {firebaseUser && (
            <button
              onClick={async () => {
                const res = await onSeedCloud();
                showToast(res.ok ? 'ok' : 'err', res.message);
              }}
              className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#F5B700] text-[#0B1F3A] text-xs font-extrabold hover:bg-[#FACC15] whitespace-nowrap cursor-pointer"
            >
              <CloudUpload className="w-4 h-4" />
              <span>{cloudSynced ? 'Firestore sincronizado' : 'Subir semilla a Firestore'}</span>
            </button>
          )}
        </div>

        {/* SECTION: PEDIDOS */}
        {section === 'pedidos' && (
          <section className="space-y-4">
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {(
                [
                  { id: 'todos', label: 'Todos' },
                  { id: 'buscando_conductor', label: 'Buscando' },
                  { id: 'en_camino', label: 'En camino' },
                  { id: 'llego', label: 'Llegó' },
                  { id: 'entregado', label: 'Entregados' },
                  { id: 'cancelado', label: 'Cancelados' },
                ] as Array<{ id: OrderFilter; label: string }>
              ).map((f) => (
                <button
                  key={f.id}
                  onClick={() => setOrderFilter(f.id)}
                  className={`h-9 px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                    orderFilter === f.id
                      ? 'bg-[#0B1F3A] text-white'
                      : 'bg-white border border-slate-200 text-slate-600 hover:text-[#0B1F3A]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
              <table className="w-full text-left text-sm min-w-[820px]">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-600">
                  <tr>
                    <th className="py-3 px-4">Pedido</th>
                    <th className="py-3 px-4">Cliente / Dirección</th>
                    <th className="py-3 px-4">Producto</th>
                    <th className="py-3 px-4">Estado</th>
                    <th className="py-3 px-4">Conductor</th>
                    <th className="py-3 px-4 text-right">Cobro COP</th>
                    <th className="py-3 px-4 text-center">PIN soporte</th>
                    <th className="py-3 px-4 text-right">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredOrders.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-sm text-slate-500">
                        No hay pedidos en este estado.
                      </td>
                    </tr>
                  ) : (
                    filteredOrders.map((order) => {
                      const adminPin = getOrderPinForAdmin(order.id);
                      const closed =
                        order.status === 'entregado' || order.status === 'cancelado';
                      return (
                        <tr key={order.id} className="hover:bg-slate-50/70">
                          <td className="py-3.5 px-4 font-mono text-xs text-slate-700 whitespace-nowrap tabular-nums">
                            <p className="font-bold text-[#0B1F3A]">{order.id}</p>
                            <p className="text-[11px] text-slate-500">
                              {formatDateShort(order.createdAt)}
                            </p>
                          </td>
                          <td className="py-3.5 px-4 max-w-[200px]">
                            <p className="font-semibold text-[#0B1F3A] truncate">
                              {order.customerName}
                            </p>
                            <p className="text-xs text-slate-500 truncate">{order.address}</p>
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <p className="font-semibold text-[#0B1F3A]">{order.productName}</p>
                            <p className="text-xs text-slate-500">
                              Com. {formatCOP(order.commissionAmount)}
                              {order.bonusApplied ? ' · Bono -$10.000' : ''}
                            </p>
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <span className={`text-xs font-bold ${statusColor(order.status)}`}>
                              {statusLabel(order.status)}
                            </span>
                            {order.pinLocked && (
                              <p className="text-[11px] text-red-600 font-semibold">
                                PIN bloqueado
                              </p>
                            )}
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap text-xs text-slate-700">
                            {order.driverName ? (
                              <>
                                <p className="font-semibold text-[#0B1F3A]">{order.driverName}</p>
                                <p className="font-mono text-slate-500">{order.driverPlate}</p>
                              </>
                            ) : (
                              <span className="text-slate-400">Sin asignar</span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono font-bold text-[#0B1F3A] tabular-nums whitespace-nowrap">
                            {formatCOP(order.totalToCollect)}
                          </td>
                          <td className="py-3.5 px-4 text-center whitespace-nowrap">
                            {adminPin ? (
                              <span className="font-mono text-sm font-extrabold text-[#0B1F3A] bg-amber-100 px-2.5 py-1 rounded-lg tabular-nums">
                                {adminPin}
                              </span>
                            ) : (
                              <span className="text-[11px] font-semibold text-slate-500">
                                Al aceptar
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            {!closed ? (
                              <button
                                onClick={() => {
                                  setModalOrder(order);
                                  setManualStatus('cancelado');
                                  setCancelReason('');
                                }}
                                className="h-9 px-3 rounded-lg border border-red-200 text-red-700 text-xs font-bold hover:bg-red-50 transition-colors cursor-pointer"
                              >
                                Cerrar / Cancelar
                              </button>
                            ) : (
                              <span className="text-xs text-slate-400">
                                {order.cancelReason ? 'Cerrado manual' : 'Finalizado'}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* SECTION: CONDUCTORES */}
        {section === 'conductores' && (
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 space-y-3">
              {drivers.map((d) => (
                <div
                  key={d.id}
                  className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    {d.photoUrl ? (
                      <img
                        src={d.photoUrl}
                        alt={d.name}
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-xl object-cover shrink-0 bg-slate-100"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-xl bg-[#0B1F3A] text-[#F5B700] flex items-center justify-center font-extrabold shrink-0">
                        {d.name.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <h3 className="text-base font-extrabold text-[#0B1F3A] truncate">
                        {d.name}
                      </h3>
                      <p className="text-xs text-slate-500 font-mono tabular-nums">
                        {d.plate} · {d.zone} · {d.accountStatus === 'activo' ? 'Aprobado' : 'Bloqueado'}
                      </p>
                      <p
                        className={`text-sm font-extrabold font-mono tabular-nums mt-0.5 ${
                          d.walletBalance < 3500 ? 'text-red-600' : 'text-emerald-700'
                        }`}
                      >
                        Saldo prepago: {formatCOP(d.walletBalance)} COP
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => {
                        setRechargeDriver(d);
                        setRechargeAmount('50000');
                        setRechargeNote('Recarga Bancolombia confirmada');
                      }}
                      className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl bg-[#F5B700] text-[#0B1F3A] text-xs font-extrabold hover:bg-[#FACC15] cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Recargar Saldo</span>
                    </button>
                    <button
                      onClick={() => {
                        const nextStatus: DriverAccountStatus =
                          d.accountStatus === 'activo' ? 'bloqueado' : 'activo';
                        onSetDriverStatus(d.id, nextStatus);
                        showToast(
                          'ok',
                          `${d.name} ahora está ${nextStatus === 'activo' ? 'aprobado' : 'bloqueado'}.`,
                        );
                      }}
                      className={`inline-flex items-center gap-1.5 h-10 px-3 rounded-xl border text-xs font-bold cursor-pointer whitespace-nowrap ${
                        d.accountStatus === 'activo'
                          ? 'border-slate-200 text-slate-700 hover:bg-slate-50'
                          : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                      }`}
                    >
                      <Ban className="w-3.5 h-3.5" />
                      <span>{d.accountStatus === 'activo' ? 'Bloquear' : 'Aprobar'}</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5">
              <div className="flex items-center gap-2 mb-4">
                <Wallet className="w-5 h-5 text-[#0B1F3A]" />
                <h3 className="text-base font-extrabold text-[#0B1F3A]">
                  Movimientos de Saldo Prepago
                </h3>
              </div>
              <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
                {walletTransactions.map((tx) => {
                  const drv = drivers.find((d) => d.id === tx.driverId);
                  return (
                    <div key={tx.id} className="py-3 flex items-start justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-bold text-[#0B1F3A]">{drv?.name ?? tx.driverId}</p>
                        <p className="text-slate-600 mt-0.5">{tx.note}</p>
                        <p className="text-slate-400 mt-0.5 tabular-nums">
                          {formatDateShort(tx.createdAt)}
                        </p>
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0">
                        <p
                          className={`font-extrabold ${
                            tx.amount >= 0 ? 'text-emerald-700' : 'text-red-600'
                          }`}
                        >
                          {tx.amount >= 0 ? '+' : ''}{formatCOP(tx.amount)}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {formatCOP(tx.balanceAfter)}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        )}

        {/* SECTION: USUARIOS (MONITOREO DE COMPORTAMIENTO) */}
        {section === 'usuarios' && (
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <h3 className="text-base font-extrabold text-[#0B1F3A]">
                Clientes registrados ({users.length})
              </h3>
              <div className="divide-y divide-slate-100">
                {users.map((u) => {
                  const userOrders = orders.filter((o) => o.customerId === u.uid);
                  return (
                    <div key={u.uid} className="py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#0B1F3A] truncate">{u.name}</p>
                        <p className="text-xs text-slate-500 truncate">
                          {u.email || u.uid} · {userOrders.length} solicitud{userOrders.length === 1 ? '' : 'es'}
                        </p>
                      </div>
                      <span className="font-mono text-xs font-extrabold text-[#0B1F3A] tabular-nums shrink-0">
                        {u.pointsBalance} pts
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <h3 className="text-base font-extrabold text-[#0B1F3A]">
                Movimientos recientes de Puntos
              </h3>
              <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
                {pointsTransactions.map((tx) => (
                  <div key={tx.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-[#0B1F3A]">{tx.note}</p>
                      <p className="text-slate-500 tabular-nums">{formatDateShort(tx.createdAt)}</p>
                    </div>
                    <span
                      className={`font-mono font-extrabold tabular-nums shrink-0 ${
                        tx.points >= 0 ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {tx.points >= 0 ? '+' : ''}{tx.points} pts
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* SECTION: PRODUCTOS (4 Fixed Editable) */}
        {section === 'productos' && (
          <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {products.map((p) => {
              const isEditing = editingProdId === p.id;
              return (
                <div
                  key={p.id}
                  className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex gap-4"
                >
                  <img
                    src={p.imageUrl}
                    alt={p.name}
                    referrerPolicy="no-referrer"
                    className="w-24 h-24 rounded-xl object-cover bg-slate-100 shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    {isEditing ? (
                      <div className="space-y-2.5">
                        <input
                          value={prodDraft.name}
                          onChange={(e) => setProdDraft({ ...prodDraft, name: e.target.value })}
                          className="w-full h-9 rounded-lg border border-slate-300 px-2.5 text-sm font-semibold"
                        />
                        <div className="grid grid-cols-2 gap-2 text-xs">
                          <label>
                            <span className="text-slate-500">Precio COP</span>
                            <input
                              type="number"
                              value={prodDraft.price}
                              onChange={(e) => setProdDraft({ ...prodDraft, price: e.target.value })}
                              className="mt-0.5 w-full h-9 rounded-lg border border-slate-300 px-2 font-mono"
                            />
                          </label>
                          <label>
                            <span className="text-slate-500">Comisión COP</span>
                            <input
                              type="number"
                              value={prodDraft.commission}
                              onChange={(e) =>
                                setProdDraft({ ...prodDraft, commission: e.target.value })
                              }
                              className="mt-0.5 w-full h-9 rounded-lg border border-slate-300 px-2 font-mono"
                            />
                          </label>
                          <label>
                            <span className="text-slate-500">Puntos</span>
                            <input
                              type="number"
                              value={prodDraft.pointsReward}
                              onChange={(e) =>
                                setProdDraft({ ...prodDraft, pointsReward: e.target.value })
                              }
                              className="mt-0.5 w-full h-9 rounded-lg border border-slate-300 px-2 font-mono"
                            />
                          </label>
                          <label>
                            <span className="text-slate-500">Reserva COP</span>
                            <input
                              type="number"
                              value={prodDraft.reserveAmount}
                              onChange={(e) =>
                                setProdDraft({ ...prodDraft, reserveAmount: e.target.value })
                              }
                              className="mt-0.5 w-full h-9 rounded-lg border border-slate-300 px-2 font-mono"
                            />
                          </label>
                        </div>
                        <div className="flex gap-2">
                          <button
                            onClick={() => saveProduct(p.id)}
                            className="h-9 px-3.5 rounded-lg bg-[#0B1F3A] text-white text-xs font-bold cursor-pointer"
                          >
                            Guardar
                          </button>
                          <button
                            onClick={() => setEditingProdId(null)}
                            className="h-9 px-3 rounded-lg bg-slate-100 text-slate-600 text-xs font-bold cursor-pointer"
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <p className="text-xs text-slate-500">{p.weightLabel}</p>
                        <h3 className="text-base font-extrabold text-[#0B1F3A]">{p.name}</h3>
                        <div className="mt-2 grid grid-cols-2 gap-y-1 text-xs font-mono tabular-nums text-slate-700">
                          <span>Precio: <strong>{formatCOP(p.price)}</strong></span>
                          <span>Comisión: <strong>{formatCOP(p.commission)}</strong></span>
                          <span>Puntos: <strong>+{p.pointsReward} pts</strong></span>
                          <span>Reserva: <strong>{formatCOP(p.reserveAmount)}</strong></span>
                        </div>
                        <button
                          onClick={() => openEditProduct(p)}
                          className="mt-3 h-9 px-3.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-bold text-[#0B1F3A] cursor-pointer"
                        >
                          Editar producto
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </section>
        )}

        {/* SECTION: FIDELIZACIÓN */}
        {section === 'fidelizacion' && (
          <section className="max-w-xl bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <h2 className="text-lg font-extrabold text-[#0B1F3A]">
              Configuración de Puntos RutaGas
            </h2>
            <p className="text-xs text-slate-600">
              Ajusta las reglas globales de acumulación y redención de bonos dentro de la app.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block">
                <span className="text-xs font-bold text-[#0B1F3A]">
                  Valor de 1 punto (COP)
                </span>
                <input
                  type="number"
                  value={loyaltyDraft.pointValueCop}
                  onChange={(e) =>
                    setLoyaltyDraft({ ...loyaltyDraft, pointValueCop: e.target.value })
                  }
                  className="mt-1 w-full h-11 rounded-xl border border-slate-200 px-3 font-mono text-sm"
                />
              </label>
              <label className="block">
                <span className="text-xs font-bold text-[#0B1F3A]">
                  Meta de redención (pts)
                </span>
                <input
                  type="number"
                  value={loyaltyDraft.redemptionGoalPoints}
                  onChange={(e) =>
                    setLoyaltyDraft({ ...loyaltyDraft, redemptionGoalPoints: e.target.value })
                  }
                  className="mt-1 w-full h-11 rounded-xl border border-slate-200 px-3 font-mono text-sm"
                />
              </label>
              <label className="block">
                <span className="text-xs font-bold text-[#0B1F3A]">
                  Valor Bono RutaGas (COP)
                </span>
                <input
                  type="number"
                  value={loyaltyDraft.bonusValueCop}
                  onChange={(e) =>
                    setLoyaltyDraft({ ...loyaltyDraft, bonusValueCop: e.target.value })
                  }
                  className="mt-1 w-full h-11 rounded-xl border border-slate-200 px-3 font-mono text-sm"
                />
              </label>
              <label className="block">
                <span className="text-xs font-bold text-[#0B1F3A]">
                  Bono de bienvenida (pts)
                </span>
                <input
                  type="number"
                  value={loyaltyDraft.welcomeBonusPoints}
                  onChange={(e) =>
                    setLoyaltyDraft({ ...loyaltyDraft, welcomeBonusPoints: e.target.value })
                  }
                  className="mt-1 w-full h-11 rounded-xl border border-slate-200 px-3 font-mono text-sm"
                />
              </label>
            </div>
            <button
              onClick={() => {
                onUpdateLoyaltySettings({
                  pointValueCop: Math.max(1, parseInt(loyaltyDraft.pointValueCop, 10) || 100),
                  redemptionGoalPoints: Math.max(
                    10,
                    parseInt(loyaltyDraft.redemptionGoalPoints, 10) || 100,
                  ),
                  bonusValueCop: Math.max(100, parseInt(loyaltyDraft.bonusValueCop, 10) || 10000),
                  welcomeBonusPoints: Math.max(
                    0,
                    parseInt(loyaltyDraft.welcomeBonusPoints, 10) || 20,
                  ),
                });
                showToast('ok', 'Configuración de fidelización guardada.');
              }}
              className="h-12 px-6 rounded-xl bg-[#0B1F3A] text-white text-sm font-bold hover:bg-[#102A4C] cursor-pointer"
            >
              Guardar configuración
            </button>
          </section>
        )}
      </main>

      {/* MODAL: Close / Cancel Order Manually */}
      {modalOrder && (
        <div className="fixed inset-0 z-[100] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-extrabold text-[#0B1F3A]">
                  Gestionar pedido {modalOrder.id}
                </h3>
                <p className="text-xs text-slate-500">
                  PIN de soporte: <strong className="font-mono">{getOrderPinForAdmin(modalOrder.id)}</strong>
                </p>
              </div>
              <button
                onClick={() => setModalOrder(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setManualStatus('cancelado')}
                className={`h-10 rounded-xl text-xs font-bold cursor-pointer ${
                  manualStatus === 'cancelado'
                    ? 'bg-red-600 text-white'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                Cancelar pedido
              </button>
              <button
                type="button"
                onClick={() => setManualStatus('entregado')}
                className={`h-10 rounded-xl text-xs font-bold cursor-pointer ${
                  manualStatus === 'entregado'
                    ? 'bg-emerald-700 text-white'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                Cerrar entregado
              </button>
            </div>

            <label className="block">
              <span className="text-xs font-bold text-[#0B1F3A]">
                Motivo obligatorio
              </span>
              <textarea
                rows={3}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Ej. Cliente no respondió en portería tras 2 llamadas de soporte."
                className="mt-1 w-full rounded-xl border border-slate-200 p-3 text-sm focus:outline-none focus:border-[#0B1F3A]"
              />
            </label>

            <button
              disabled={!cancelReason.trim()}
              onClick={() => {
                const res = onCancelOrCloseOrder(modalOrder.id, cancelReason, manualStatus);
                showToast(res.ok ? 'ok' : 'err', res.message);
                if (res.ok) setModalOrder(null);
              }}
              className="w-full h-12 rounded-xl bg-[#0B1F3A] text-white text-sm font-bold disabled:opacity-45 cursor-pointer"
            >
              Confirmar cambio de estado
            </button>
          </div>
        </div>
      )}

      {/* MODAL: Recharge Driver Prepaid Wallet */}
      {rechargeDriver && (
        <div className="fixed inset-0 z-[100] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-extrabold text-[#0B1F3A]">
                  Recargar Saldo Prepago
                </h3>
                <p className="text-xs text-slate-600">
                  {rechargeDriver.name} · Placa {rechargeDriver.plate} · Actual{' '}
                  <strong className="font-mono">{formatCOP(rechargeDriver.walletBalance)}</strong>
                </p>
              </div>
              <button
                onClick={() => setRechargeDriver(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex gap-2">
              {['20000', '50000', '100000'].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setRechargeAmount(amt)}
                  className={`flex-1 h-10 rounded-xl text-xs font-bold font-mono cursor-pointer ${
                    rechargeAmount === amt
                      ? 'bg-[#0B1F3A] text-[#F5B700]'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {formatCOP(parseInt(amt, 10))}
                </button>
              ))}
            </div>

            <label className="block">
              <span className="text-xs font-bold text-[#0B1F3A]">Monto en COP</span>
              <input
                type="number"
                value={rechargeAmount}
                onChange={(e) => setRechargeAmount(e.target.value)}
                className="mt-1 w-full h-11 rounded-xl border border-slate-200 px-3 font-mono text-sm"
              />
            </label>

            <label className="block">
              <span className="text-xs font-bold text-[#0B1F3A]">
                Referencia / nota Bancolombia
              </span>
              <input
                type="text"
                value={rechargeNote}
                onChange={(e) => setRechargeNote(e.target.value)}
                className="mt-1 w-full h-11 rounded-xl border border-slate-200 px-3 text-sm"
              />
            </label>

            <button
              onClick={() => {
                const res = onRechargeDriver(
                  rechargeDriver.id,
                  parseInt(rechargeAmount, 10),
                  rechargeNote,
                );
                showToast(res.ok ? 'ok' : 'err', res.message);
                if (res.ok) setRechargeDriver(null);
              }}
              className="w-full h-12 rounded-xl bg-[#F5B700] text-[#0B1F3A] text-sm font-extrabold hover:bg-[#FACC15] cursor-pointer"
            >
              Confirmar recarga
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
