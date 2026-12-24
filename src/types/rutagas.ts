export type AppRole = 'cliente' | 'conductor' | 'admin';

export type OrderStatus =
  | 'buscando_conductor'
  | 'en_camino'
  | 'llego'
  | 'entregado'
  | 'cancelado';

export type DriverAccountStatus = 'activo' | 'bloqueado' | 'pendiente';

export type ProductCategory = 'hogar' | 'comercial' | 'accesorio';

export type WalletTxType = 'recarga_admin' | 'comision_pedido' | 'reembolso_bono';

export type PointsTxType = 'bienvenida' | 'entrega_ganada' | 'bono_redimido' | 'ajuste_admin';

export interface UserProfile {
  uid: string;
  name: string;
  email?: string;
  role: AppRole;
  pointsBalance: number;
  welcomeBonusClaimed: boolean;
  defaultAddress?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Driver {
  id: string;
  userId?: string;
  name: string;
  plate: string;
  vehicleModel: string;
  zone: string;
  photoUrl?: string;
  isAvailable: boolean;
  accountStatus: DriverAccountStatus;
  walletBalance: number;
  lat: number;
  lng: number;
  rating: number;
  completedDeliveries: number;
  activeOrderId?: string;
  updatedAt: string;
}

export interface Product {
  id: string;
  name: string;
  subtitle: string;
  category: ProductCategory;
  price: number;
  commission: number;
  pointsReward: number;
  reserveAmount: number;
  weightLabel: string;
  imageUrl: string;
  active: boolean;
  sortOrder: number;
}

/**
 * Public Order document stored in `/orders/{orderId}`.
 * STRICT RULE: Never includes plaintext `deliveryPin`.
 */
export interface Order {
  id: string;
  customerId: string;
  customerName: string;
  driverId?: string;
  driverName?: string;
  driverPlate?: string;
  driverPhotoUrl?: string;
  productId: string;
  productName: string;
  productPrice: number;
  commissionAmount: number;
  pointsReward: number;
  reserveAmount: number;
  bonusApplied: boolean;
  bonusDiscount: number;
  bonusPointsUsed: number;
  totalToCollect: number;
  paymentMethod: 'contra_entrega';
  address: string;
  reference: string;
  lat: number;
  lng: number;
  zone: string;
  status: OrderStatus;
  dispatchRadiusKm: number;
  pinHash: string;
  pinSalt: string;
  pinAttempts: number;
  pinLocked: boolean;
  cancelReason?: string;
  distanceKmAtAccept?: number;
  etaMinutes?: number;
  createdAt: string;
  updatedAt: string;
  acceptedAt?: string;
  deliveredAt?: string;
}

/**
 * Isolated secret PIN stored in `/order_secrets/{orderId}`.
 * Accessible only to owning customer and Admin — NEVER passed to Driver views.
 */
export interface OrderSecret {
  orderId: string;
  customerId: string;
  deliveryPin: string;
  createdAt: string;
}

export interface Message {
  id: string;
  orderId: string;
  senderId: string;
  senderRole: AppRole;
  senderName: string;
  text: string;
  createdAt: string;
}

export interface WalletTransaction {
  id: string;
  driverId: string;
  orderId?: string;
  type: WalletTxType;
  amount: number;
  balanceAfter: number;
  note: string;
  createdAt: string;
}

export interface PointsTransaction {
  id: string;
  userId: string;
  orderId?: string;
  type: PointsTxType;
  points: number;
  copValue: number;
  note: string;
  createdAt: string;
}

export interface LoyaltySettings {
  id: string;
  pointValueCop: number;
  redemptionGoalPoints: number;
  bonusValueCop: number;
  welcomeBonusPoints: number;
  updatedAt: string;
}

export interface RutaGasDatabaseState {
  users: UserProfile[];
  drivers: Driver[];
  products: Product[];
  orders: Order[];
  order_secrets: OrderSecret[];
  messages: Message[];
  wallet_transactions: WalletTransaction[];
  points_transactions: PointsTransaction[];
  loyalty_settings: LoyaltySettings;
  version: number;
}
