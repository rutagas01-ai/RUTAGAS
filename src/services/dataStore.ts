import { useCallback, useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  ADMIN_EMAIL,
  auth,
  db,
  handleFirestoreError,
  OperationType,
  testConnection,
} from './firebase';
import { buildSeedDatabase, DEMO_CUSTOMER_ID } from './seedData';
import type {
  AppRole,
  Driver,
  DriverAccountStatus,
  LoyaltySettings,
  Message,
  Order,
  OrderStatus,
  PointsTransaction,
  Product,
  RutaGasDatabaseState,
  WalletTransaction,
} from '../types/rutagas';
import {
  createPinSecret,
  estimateMinutesFromKm,
  formatCOP,
  getProgressiveRadiusKm,
  haversineKm,
  makeId,
  verifyPinAgainstOrder,
} from '../utils/geoAndCrypto';

const STORAGE_KEY = 'rutagas_firestore_mirror_v1';
const CHANNEL_NAME = 'rutagas_realtime_sync_v1';

const broadcastChannel =
  typeof window !== 'undefined' && 'BroadcastChannel' in window
    ? new BroadcastChannel(CHANNEL_NAME)
    : null;

function loadInitialState(): RutaGasDatabaseState {
  if (typeof window === 'undefined') return buildSeedDatabase();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seed = buildSeedDatabase();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
      return seed;
    }
    const parsed = JSON.parse(raw) as RutaGasDatabaseState;
    if (!parsed.products?.length || !parsed.drivers?.length) {
      const seed = buildSeedDatabase();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
      return seed;
    }
    return parsed;
  } catch {
    return buildSeedDatabase();
  }
}

function persistState(next: RutaGasDatabaseState) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    broadcastChannel?.postMessage({ type: 'state_updated', updatedAt: Date.now() });
  } catch (err) {
    console.error('Error guardando estado local RutaGas:', err);
  }
}

export interface CreateOrderInput {
  customerId: string;
  customerName: string;
  productId: string;
  address: string;
  reference: string;
  zone: string;
  lat: number;
  lng: number;
  useBonus: boolean;
}

export interface VerifyPinResult {
  ok: boolean;
  locked?: boolean;
  attemptsLeft?: number;
  walletDelta?: number;
  newBalance?: number;
  pointsAwarded?: number;
  message: string;
}

export function useRutaGasStore(firebaseUser: User | null, authReady: boolean) {
  const [state, setState] = useState<RutaGasDatabaseState>(() => loadInitialState());
  const [firestoreOnline, setFirestoreOnline] = useState(false);
  const [cloudSynced, setCloudSynced] = useState(false);

  // Startup connection validation required by Firebase integration rules
  useEffect(() => {
    let active = true;
    testConnection().then((ok) => {
      if (active) setFirestoreOnline(ok);
    });
    return () => {
      active = false;
    };
  }, []);

  // Cross-tab real-time sync (BroadcastChannel + storage event)
  useEffect(() => {
    const syncFromStorage = () => {
      setState(loadInitialState());
    };
    const onMessage = () => syncFromStorage();
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) syncFromStorage();
    };
    broadcastChannel?.addEventListener('message', onMessage);
    window.addEventListener('storage', onStorage);
    return () => {
      broadcastChannel?.removeEventListener('message', onMessage);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  // Optional real-time Firestore subscription when signed in with Google
  useEffect(() => {
    if (!authReady || !firebaseUser) {
      setCloudSynced(false);
      return;
    }
    const unsubs: Array<() => void> = [];
    // Always fetch public products & loyalty settings from Firestore if populated
    const prodUnsub = onSnapshot(
      collection(db, 'products'),
      (snap) => {
        if (!snap.empty) {
          const remoteProducts = snap.docs
            .map((d) => d.data() as Product)
            .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
          setState((prev) => ({ ...prev, products: remoteProducts }));
          setCloudSynced(true);
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'products');
      },
    );
    unsubs.push(prodUnsub);

    const settingsUnsub = onSnapshot(
      collection(db, 'loyalty_settings'),
      (snap) => {
        const defaultDoc = snap.docs.find((d) => d.id === 'default');
        if (defaultDoc) {
          setState((prev) => ({ ...prev, loyalty_settings: defaultDoc.data() as LoyaltySettings }));
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'loyalty_settings');
      },
    );
    unsubs.push(settingsUnsub);

    const driversUnsub = onSnapshot(
      collection(db, 'drivers'),
      (snap) => {
        if (!snap.empty) {
          const remoteDrivers = snap.docs.map((d) => d.data() as Driver);
          setState((prev) => ({ ...prev, drivers: remoteDrivers }));
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'drivers');
      },
    );
    unsubs.push(driversUnsub);

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, firebaseUser]);

  const commit = useCallback((updater: (prev: RutaGasDatabaseState) => RutaGasDatabaseState) => {
    setState((prev) => {
      const next = updater(prev);
      persistState(next);
      return next;
    });
  }, []);

  // Safe cloud mirror helper (only writes to Firestore when authenticated and verified)
  const syncDocIfAdminOrSigned = useCallback(
    async (col: string, id: string, data: unknown) => {
      const current = auth.currentUser;
      if (!current || !current.emailVerified) return;
      try {
        await setDoc(doc(db, col, id), data as Record<string, unknown>, { merge: true });
      } catch (err) {
        // Keep local test mode working smoothly; log structured context only for verified admins
        if (current.email === ADMIN_EMAIL) {
          console.warn(`Firestore sync deferred on ${col}/${id}:`, err);
        }
      }
    },
    [],
  );

  // Explicit one-time admin seed to Firestore (never auto-seeds on mount)
  const seedFirestoreCloud = useCallback(async (): Promise<{ ok: boolean; message: string }> => {
    const current = auth.currentUser;
    if (!current || current.email !== ADMIN_EMAIL) {
      return {
        ok: false,
        message: `Inicia sesión con la cuenta de administrador (${ADMIN_EMAIL}) para sembrar datos en la nube.`,
      };
    }
    try {
      const existingProds = await getDocs(collection(db, 'products'));
      if (!existingProds.empty) {
        return { ok: true, message: 'Firestore ya contiene el catálogo inicial de RutaGas.' };
      }
      const batch = writeBatch(db);
      state.products.forEach((p) => batch.set(doc(db, 'products', p.id), p));
      state.drivers.forEach((d) => batch.set(doc(db, 'drivers', d.id), d));
      batch.set(doc(db, 'loyalty_settings', 'default'), state.loyalty_settings);
      await batch.commit();
      setCloudSynced(true);
      return { ok: true, message: 'Catálogo, conductores y fidelización sincronizados en Firestore.' };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'products');
    }
  }, [state.drivers, state.loyalty_settings, state.products]);

  const resetDemoData = useCallback(() => {
    const fresh = buildSeedDatabase();
    persistState(fresh);
    setState(fresh);
  }, []);

  /**
   * STRICT BLIND PIN ACCESSORS
   * - Driver never receives `order_secrets` or any `deliveryPin` property.
   * - Only owning customer and Admin can retrieve the plaintext PIN.
   */
  const getOrderPinForCustomer = useCallback(
    (orderId: string, customerId: string): string | null => {
      const secret = state.order_secrets.find(
        (s) => s.orderId === orderId && s.customerId === customerId,
      );
      return secret?.deliveryPin ?? null;
    },
    [state.order_secrets],
  );

  const getOrderPinForAdmin = useCallback(
    (orderId: string): string | null => {
      const secret = state.order_secrets.find((s) => s.orderId === orderId);
      return secret?.deliveryPin ?? null;
    },
    [state.order_secrets],
  );

  // Welcome bonus grant for a new customer account
  const ensureCustomerProfile = useCallback(
    (uid: string, name: string, email?: string) => {
      commit((prev) => {
        if (prev.users.some((u) => u.uid === uid)) return prev;
        const now = new Date().toISOString();
        const welcomePts = prev.loyalty_settings.welcomeBonusPoints;
        const newUser = {
          uid,
          name,
          email,
          role: 'cliente' as AppRole,
          pointsBalance: welcomePts,
          welcomeBonusClaimed: true,
          createdAt: now,
          updatedAt: now,
        };
        const welcomeTx: PointsTransaction = {
          id: makeId('ptx'),
          userId: uid,
          type: 'bienvenida',
          points: welcomePts,
          copValue: welcomePts * prev.loyalty_settings.pointValueCop,
          note: `Bono de bienvenida automático (+${welcomePts} pts)`,
          createdAt: now,
        };
        return {
          ...prev,
          users: [newUser, ...prev.users],
          points_transactions: [welcomeTx, ...prev.points_transactions],
        };
      });
    },
    [commit],
  );

  const createOrder = useCallback(
    async (input: CreateOrderInput): Promise<{ order: Order } | null> => {
      const product = state.products.find((p) => p.id === input.productId);
      if (!product) return null;

      const customer = state.users.find((u) => u.uid === input.customerId);
      const settings = state.loyalty_settings;
      const canUseBonus =
        input.useBonus && (customer?.pointsBalance ?? 0) >= settings.redemptionGoalPoints;

      const bonusDiscount = canUseBonus ? Math.min(settings.bonusValueCop, product.price) : 0;
      const bonusPointsUsed = canUseBonus ? settings.redemptionGoalPoints : 0;
      const totalToCollect = Math.max(0, product.price - bonusDiscount);

      const now = new Date().toISOString();
      const orderId = `ord-${Math.floor(1000 + Math.random() * 8999)}-${Date.now().toString(36).slice(-3)}`;

      // PIN is generated ONLY when a driver accepts the order.
      const newOrder: Order = {
        id: orderId,
        customerId: input.customerId,
        customerName: input.customerName,
        productId: product.id,
        productName: product.name,
        productPrice: product.price,
        commissionAmount: product.commission,
        pointsReward: product.pointsReward,
        reserveAmount: product.reserveAmount,
        bonusApplied: canUseBonus,
        bonusDiscount,
        bonusPointsUsed,
        totalToCollect,
        paymentMethod: 'contra_entrega',
        address: input.address.trim(),
        reference: input.reference.trim(),
        lat: input.lat,
        lng: input.lng,
        zone: input.zone,
        status: 'buscando_conductor',
        dispatchRadiusKm: 1.5,
        pinHash: '',
        pinSalt: '',
        pinAttempts: 0,
        pinLocked: false,
        createdAt: now,
        updatedAt: now,
      };

      commit((prev) => {
        const nextUsers = prev.users.map((u) =>
          u.uid === input.customerId
            ? {
                ...u,
                pointsBalance: Math.max(0, u.pointsBalance - bonusPointsUsed),
                defaultAddress: input.address.trim(),
                updatedAt: now,
              }
            : u,
        );

        const nextPointsTx = [...prev.points_transactions];
        if (canUseBonus) {
          nextPointsTx.unshift({
            id: makeId('ptx'),
            userId: input.customerId,
            orderId,
            type: 'bono_redimido',
            points: -bonusPointsUsed,
            copValue: -bonusDiscount,
            note: `Bono RutaGas redimido en pedido ${orderId} (-${formatCOP(bonusDiscount)})`,
            createdAt: now,
          });
        }

        return {
          ...prev,
          users: nextUsers,
          orders: [newOrder, ...prev.orders],
          points_transactions: nextPointsTx,
        };
      });

      return { order: newOrder };
    },
    [commit, state.loyalty_settings, state.products, state.users],
  );

  const setDriverAvailability = useCallback(
    (driverId: string, isAvailable: boolean) => {
      const now = new Date().toISOString();
      commit((prev) => ({
        ...prev,
        drivers: prev.drivers.map((d) =>
          d.id === driverId ? { ...d, isAvailable, updatedAt: now } : d,
        ),
      }));
    },
    [commit],
  );

  const updateDriverLocation = useCallback(
    (driverId: string, lat: number, lng: number, zone?: string) => {
      const now = new Date().toISOString();
      commit((prev) => ({
        ...prev,
        drivers: prev.drivers.map((d) =>
          d.id === driverId
            ? { ...d, lat, lng, zone: zone ?? d.zone, updatedAt: now }
            : d,
        ),
      }));
    },
    [commit],
  );

  const acceptOrder = useCallback(
    async (orderId: string, driverId: string): Promise<{ ok: boolean; message: string }> => {
      const driver = state.drivers.find((d) => d.id === driverId);
      const order = state.orders.find((o) => o.id === orderId);
      if (!driver || !order) return { ok: false, message: 'Pedido o conductor no encontrado.' };
      if (driver.accountStatus !== 'activo') {
        return { ok: false, message: 'Tu cuenta no está activa. Contacta al administrador.' };
      }
      if (!driver.isAvailable) {
        return { ok: false, message: 'Activa "EN RUTA (Disponible)" para aceptar pedidos.' };
      }
      if (driver.activeOrderId) {
        return {
          ok: false,
          message: 'Tienes un pedido activo sin cerrar. Finalízalo con el código PIN antes de aceptar otro.',
        };
      }
      if (order.status !== 'buscando_conductor') {
        return { ok: false, message: 'Este pedido ya fue tomado o cancelado.' };
      }
      if (driver.walletBalance < order.commissionAmount) {
        return {
          ok: false,
          message: `Saldo prepago insuficiente (${formatCOP(driver.walletBalance)}). Necesitas al menos ${formatCOP(order.commissionAmount)} para cubrir la comisión.`,
        };
      }

      // Generate random 4-digit PIN strictly at acceptance time — isolated from Driver UI
      const { pin, pinSalt, pinHash } = await createPinSecret();
      const distKm = haversineKm(driver.lat, driver.lng, order.lat, order.lng);
      const etaMinutes = estimateMinutesFromKm(distKm);
      const now = new Date().toISOString();
      const currentRadius = getProgressiveRadiusKm(order.createdAt);

      const newSecret = {
        orderId,
        customerId: order.customerId,
        deliveryPin: pin,
        createdAt: now,
      };

      const acceptMsg: Message = {
        id: makeId('msg'),
        orderId,
        senderId: driver.id,
        senderRole: 'conductor',
        senderName: driver.name,
        text: `¡Pedido aceptado! Salgo en ruta hacia tu dirección. Llego en aproximadamente ${etaMinutes} min. Ten listo tu código PIN de entrega.`,
        createdAt: now,
      };

      commit((prev) => ({
        ...prev,
        drivers: prev.drivers.map((d) =>
          d.id === driverId ? { ...d, activeOrderId: orderId, updatedAt: now } : d,
        ),
        order_secrets: [
          newSecret,
          ...prev.order_secrets.filter((s) => s.orderId !== orderId),
        ],
        messages: [...prev.messages, acceptMsg],
        orders: prev.orders.map((o) =>
          o.id === orderId
            ? {
                ...o,
                driverId: driver.id,
                driverName: driver.name,
                driverPlate: driver.plate,
                driverPhotoUrl: driver.photoUrl,
                status: 'en_camino',
                dispatchRadiusKm: currentRadius,
                distanceKmAtAccept: distKm,
                etaMinutes,
                pinHash,
                pinSalt,
                pinAttempts: 0,
                pinLocked: false,
                acceptedAt: now,
                updatedAt: now,
              }
            : o,
        ),
      }));

      return {
        ok: true,
        message: `Pedido aceptado (llegada estimada: ${etaMinutes} min). Se notificó al cliente y se generó su PIN de entrega.`,
      };
    },
    [commit, state.drivers, state.orders],
  );

  const markOrderArrived = useCallback(
    (orderId: string, driverId: string) => {
      const now = new Date().toISOString();
      commit((prev) => ({
        ...prev,
        orders: prev.orders.map((o) =>
          o.id === orderId && o.driverId === driverId && o.status === 'en_camino'
            ? { ...o, status: 'llego', updatedAt: now }
            : o,
        ),
      }));
    },
    [commit],
  );

  const verifyDeliveryPin = useCallback(
    async (orderId: string, driverId: string, pinAttempt: string): Promise<VerifyPinResult> => {
      const order = state.orders.find((o) => o.id === orderId);
      const driver = state.drivers.find((d) => d.id === driverId);
      if (!order || !driver) {
        return { ok: false, message: 'No se encontró el pedido activo.' };
      }
      if (order.driverId !== driverId) {
        return { ok: false, message: 'Este pedido no está asignado a tu vehículo.' };
      }
      if (order.status === 'entregado' || order.status === 'cancelado') {
        return { ok: false, message: 'Este pedido ya está cerrado.' };
      }
      if (order.pinLocked || order.pinAttempts >= 5) {
        return {
          ok: false,
          locked: true,
          attemptsLeft: 0,
          message: 'Código bloqueado tras 5 intentos fallidos. Comunícate con soporte RutaGas.',
        };
      }

      const isValid = await verifyPinAgainstOrder(pinAttempt, order.pinSalt, order.pinHash);
      const now = new Date().toISOString();

      if (!isValid) {
        const nextAttempts = order.pinAttempts + 1;
        const locked = nextAttempts >= 5;
        commit((prev) => ({
          ...prev,
          orders: prev.orders.map((o) =>
            o.id === orderId
              ? { ...o, pinAttempts: nextAttempts, pinLocked: locked, updatedAt: now }
              : o,
          ),
        }));
        return {
          ok: false,
          locked,
          attemptsLeft: Math.max(0, 5 - nextAttempts),
          message: locked
            ? 'Código bloqueado tras 5 intentos fallidos. Solicita asistencia de soporte.'
            : 'Código incorrecto. Pídeselo al cliente.',
        };
      }

      // Compute driver prepaid wallet settlement:
      // - Without bonus: deduct commission (-commissionAmount)
      // - With bonus ($10.000): reimburse difference (bonusDiscount - commissionAmount), e.g., $10.000 - $3.000 = +$7.000
      const walletDelta = order.bonusApplied
        ? order.bonusDiscount - order.commissionAmount
        : -order.commissionAmount;
      const newBalance = driver.walletBalance + walletDelta;

      const walletTx: WalletTransaction = {
        id: makeId('wtx'),
        driverId: driver.id,
        orderId: order.id,
        type: order.bonusApplied ? 'reembolso_bono' : 'comision_pedido',
        amount: walletDelta,
        balanceAfter: newBalance,
        note: order.bonusApplied
          ? `Compensación Bono RutaGas ${formatCOP(order.bonusDiscount)} - Comisión ${formatCOP(order.commissionAmount)} (${order.id})`
          : `Comisión pedido ${order.id} (${order.productName})`,
        createdAt: now,
      };

      const pointsTx: PointsTransaction = {
        id: makeId('ptx'),
        userId: order.customerId,
        orderId: order.id,
        type: 'entrega_ganada',
        points: order.pointsReward,
        copValue: order.pointsReward * state.loyalty_settings.pointValueCop,
        note: `Entrega confirmada con PIN · ${order.productName}`,
        createdAt: now,
      };

      const deliveredMsg: Message = {
        id: makeId('msg'),
        orderId: order.id,
        senderId: driver.id,
        senderRole: 'conductor',
        senderName: driver.name,
        text: `Código PIN verificado. Pedido entregado correctamente. ¡Gracias por elegir RutaGas!`,
        createdAt: now,
      };

      commit((prev) => ({
        ...prev,
        messages: [...prev.messages, deliveredMsg],
        orders: prev.orders.map((o) =>
          o.id === orderId
            ? {
                ...o,
                status: 'entregado',
                pinAttempts: o.pinAttempts + 1,
                deliveredAt: now,
                updatedAt: now,
              }
            : o,
        ),
        drivers: prev.drivers.map((d) =>
          d.id === driverId
            ? {
                ...d,
                walletBalance: newBalance,
                activeOrderId: undefined,
                completedDeliveries: d.completedDeliveries + 1,
                updatedAt: now,
              }
            : d,
        ),
        users: prev.users.map((u) =>
          u.uid === order.customerId
            ? {
                ...u,
                pointsBalance: u.pointsBalance + order.pointsReward,
                updatedAt: now,
              }
            : u,
        ),
        wallet_transactions: [walletTx, ...prev.wallet_transactions],
        points_transactions: [pointsTx, ...prev.points_transactions],
      }));

      return {
        ok: true,
        walletDelta,
        newBalance,
        pointsAwarded: order.pointsReward,
        message: order.bonusApplied
          ? `Entrega validada. Se acreditaron ${walletDelta >= 0 ? '+' : ''}${formatCOP(walletDelta)} en tu saldo prepago.`
          : `Entrega validada. Se descontó ${formatCOP(order.commissionAmount)} de comisión.`,
      };
    },
    [commit, state.drivers, state.loyalty_settings.pointValueCop, state.orders],
  );

  const sendMessage = useCallback(
    (orderId: string, senderId: string, senderRole: AppRole, senderName: string, text: string) => {
      const clean = text.trim();
      if (!clean) return;
      const msg: Message = {
        id: makeId('msg'),
        orderId,
        senderId,
        senderRole,
        senderName,
        text: clean.slice(0, 500),
        createdAt: new Date().toISOString(),
      };
      commit((prev) => ({
        ...prev,
        messages: [...prev.messages, msg],
      }));
    },
    [commit],
  );

  const cancelOrCloseOrder = useCallback(
    (orderId: string, reason: string, targetStatus: OrderStatus = 'cancelado') => {
      const cleanReason = reason.trim();
      if (!cleanReason) return { ok: false, message: 'Debes indicar un motivo obligatorio.' };
      const now = new Date().toISOString();

      commit((prev) => {
        const targetOrder = prev.orders.find((o) => o.id === orderId);
        if (!targetOrder) return prev;

        // If cancelled while searching or en route and customer had applied a bonus, refund the bonus points
        const shouldRefundBonus =
          targetStatus === 'cancelado' &&
          targetOrder.bonusApplied &&
          targetOrder.status !== 'entregado' &&
          targetOrder.status !== 'cancelado';

        const nextUsers = shouldRefundBonus
          ? prev.users.map((u) =>
              u.uid === targetOrder.customerId
                ? {
                    ...u,
                    pointsBalance: u.pointsBalance + targetOrder.bonusPointsUsed,
                    updatedAt: now,
                  }
                : u,
            )
          : prev.users;

        const nextPointsTx = shouldRefundBonus
          ? [
              {
                id: makeId('ptx'),
                userId: targetOrder.customerId,
                orderId,
                type: 'ajuste_admin' as const,
                points: targetOrder.bonusPointsUsed,
                copValue: targetOrder.bonusDiscount,
                note: `Devolución Bono RutaGas por cancelación (${cleanReason})`,
                createdAt: now,
              },
              ...prev.points_transactions,
            ]
          : prev.points_transactions;

        const cancelMsg: Message = {
          id: makeId('msg'),
          orderId,
          senderId: targetOrder.customerId,
          senderRole: 'cliente',
          senderName: targetOrder.customerName,
          text: `Pedido cancelado (${cleanReason}).`,
          createdAt: now,
        };

        return {
          ...prev,
          users: nextUsers,
          points_transactions: nextPointsTx,
          messages:
            targetStatus === 'cancelado'
              ? [...prev.messages, cancelMsg]
              : prev.messages,
          orders: prev.orders.map((o) =>
            o.id === orderId
              ? {
                  ...o,
                  status: targetStatus,
                  cancelReason: cleanReason,
                  deliveredAt: targetStatus === 'entregado' ? now : o.deliveredAt,
                  updatedAt: now,
                }
              : o,
          ),
          drivers: targetOrder.driverId
            ? prev.drivers.map((d) =>
                d.id === targetOrder.driverId && d.activeOrderId === orderId
                  ? { ...d, activeOrderId: undefined, updatedAt: now }
                  : d,
              )
            : prev.drivers,
        };
      });

      return { ok: true, message: 'Estado del pedido actualizado.' };
    },
    [commit],
  );

  // Admin: update product
  const updateProduct = useCallback(
    (productId: string, patch: Partial<Pick<Product, 'name' | 'subtitle' | 'price' | 'commission' | 'pointsReward' | 'reserveAmount' | 'active'>>) => {
      commit((prev) => {
        const nextProducts = prev.products.map((p) =>
          p.id === productId ? { ...p, ...patch } : p,
        );
        const updated = nextProducts.find((p) => p.id === productId);
        if (updated) syncDocIfAdminOrSigned('products', productId, updated);
        return { ...prev, products: nextProducts };
      });
    },
    [commit, syncDocIfAdminOrSigned],
  );

  // Admin: driver status & prepaid recharge
  const setDriverAccountStatus = useCallback(
    (driverId: string, accountStatus: DriverAccountStatus) => {
      const now = new Date().toISOString();
      commit((prev) => ({
        ...prev,
        drivers: prev.drivers.map((d) =>
          d.id === driverId
            ? {
                ...d,
                accountStatus,
                isAvailable: accountStatus === 'activo' ? d.isAvailable : false,
                updatedAt: now,
              }
            : d,
        ),
      }));
    },
    [commit],
  );

  const rechargeDriverWallet = useCallback(
    (driverId: string, amount: number, note: string) => {
      if (!Number.isFinite(amount) || amount <= 0) {
        return { ok: false, message: 'Ingresa un monto válido en COP.' };
      }
      const rounded = Math.round(amount);
      const now = new Date().toISOString();
      commit((prev) => {
        const driver = prev.drivers.find((d) => d.id === driverId);
        if (!driver) return prev;
        const balanceAfter = driver.walletBalance + rounded;
        const tx: WalletTransaction = {
          id: makeId('wtx'),
          driverId,
          type: 'recarga_admin',
          amount: rounded,
          balanceAfter,
          note: note.trim() || 'Recarga Bancolombia confirmada por Administrador',
          createdAt: now,
        };
        return {
          ...prev,
          drivers: prev.drivers.map((d) =>
            d.id === driverId ? { ...d, walletBalance: balanceAfter, updatedAt: now } : d,
          ),
          wallet_transactions: [tx, ...prev.wallet_transactions],
        };
      });
      return { ok: true, message: `Saldo recargado con +${formatCOP(rounded)}.` };
    },
    [commit],
  );

  // Admin: loyalty settings
  const updateLoyaltySettings = useCallback(
    (patch: Partial<Omit<LoyaltySettings, 'id' | 'updatedAt'>>) => {
      const now = new Date().toISOString();
      commit((prev) => {
        const next = { ...prev.loyalty_settings, ...patch, updatedAt: now };
        syncDocIfAdminOrSigned('loyalty_settings', 'default', next);
        return { ...prev, loyalty_settings: next };
      });
    },
    [commit, syncDocIfAdminOrSigned],
  );

  // Customer active profile helper
  const demoCustomer =
    state.users.find((u) => u.uid === DEMO_CUSTOMER_ID) ?? state.users[0];

  return {
    state,
    demoCustomer,
    firestoreOnline,
    cloudSynced,
    seedFirestoreCloud,
    resetDemoData,
    getOrderPinForCustomer,
    getOrderPinForAdmin,
    ensureCustomerProfile,
    createOrder,
    setDriverAvailability,
    updateDriverLocation,
    acceptOrder,
    markOrderArrived,
    verifyDeliveryPin,
    sendMessage,
    cancelOrCloseOrder,
    updateProduct,
    setDriverAccountStatus,
    rechargeDriverWallet,
    updateLoyaltySettings,
  };
}
