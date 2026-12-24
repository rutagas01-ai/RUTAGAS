import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth, signInWithGooglePopup, signOutFirebase } from './services/firebase';
import { useRutaGasStore } from './services/dataStore';
import { ErrorBoundary } from './components/ErrorBoundary';
import { CustomerView } from './components/CustomerView';
import { DriverView } from './components/DriverView';
import { AdminView } from './components/AdminView';
import { OfflineIndicator } from './components/PWAInstallButton';

function isAdminRoute(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return (
    params.get('panel') === 'admin' ||
    window.location.hash.startsWith('#/admin') ||
    window.location.pathname === '/admin' ||
    window.location.pathname.startsWith('/admin/')
  );
}

function RutaGasApp() {
  const [adminMode, setAdminMode] = useState<boolean>(() => isAdminRoute());
  const [driverMode, setDriverMode] = useState<boolean>(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  useEffect(() => {
    const syncRoute = () => setAdminMode(isAdminRoute());
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
    };
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const store = useRutaGasStore(firebaseUser, authReady);

  const handleGoogleSignIn = async () => {
    try {
      const user = await signInWithGooglePopup();
      store.ensureCustomerProfile(
        user.uid,
        user.displayName || 'Cliente RutaGas',
        user.email ?? undefined,
      );
    } catch (err) {
      console.warn('Inicio de sesión cancelado o bloqueado:', err);
    }
  };

  const handleSignOut = async () => {
    await signOutFirebase();
  };

  const handleExitAdmin = () => {
    window.history.pushState({}, '', '/');
    setAdminMode(false);
    setDriverMode(false);
  };

  return (
    <>
      {adminMode ? (
        <AdminView
          firebaseUser={firebaseUser}
          cloudSynced={store.cloudSynced}
          users={store.state.users}
          orders={store.state.orders}
          products={store.state.products}
          drivers={store.state.drivers}
          walletTransactions={store.state.wallet_transactions}
          pointsTransactions={store.state.points_transactions}
          loyaltySettings={store.state.loyalty_settings}
          getOrderPinForAdmin={store.getOrderPinForAdmin}
          onCancelOrCloseOrder={store.cancelOrCloseOrder}
          onUpdateProduct={store.updateProduct}
          onSetDriverStatus={store.setDriverAccountStatus}
          onRechargeDriver={store.rechargeDriverWallet}
          onUpdateLoyaltySettings={store.updateLoyaltySettings}
          onSeedCloud={store.seedFirestoreCloud}
          onResetDemo={store.resetDemoData}
          onGoogleSignIn={handleGoogleSignIn}
          onSignOut={handleSignOut}
          onSwitchRole={handleExitAdmin}
        />
      ) : driverMode ? (
        <DriverView
          drivers={store.state.drivers}
          orders={store.state.orders}
          messages={store.state.messages}
          walletTransactions={store.state.wallet_transactions}
          onSetAvailability={store.setDriverAvailability}
          onUpdateLocation={store.updateDriverLocation}
          onAcceptOrder={store.acceptOrder}
          onMarkArrived={store.markOrderArrived}
          onVerifyPin={store.verifyDeliveryPin}
          onSendMessage={store.sendMessage}
          onExitDriverMode={() => setDriverMode(false)}
        />
      ) : (
        store.demoCustomer && (
          <CustomerView
            customer={store.demoCustomer}
            products={store.state.products}
            drivers={store.state.drivers}
            orders={store.state.orders}
            messages={store.state.messages}
            pointsTransactions={store.state.points_transactions}
            loyaltySettings={store.state.loyalty_settings}
            getOrderPin={store.getOrderPinForCustomer}
            onCreateOrder={store.createOrder}
            onCancelOrder={store.cancelOrCloseOrder}
            onSendMessage={store.sendMessage}
            onEnterDriverMode={() => setDriverMode(true)}
          />
        )
      )}

      <OfflineIndicator />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <RutaGasApp />
    </ErrorBoundary>
  );
}
