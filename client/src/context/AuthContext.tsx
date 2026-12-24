import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { setAccessToken as setApiAccessToken } from '../services/api';
import {
  login as loginRequest,
  logout as logoutRequest,
  type AuthUser as ServiceAuthUser,
  type LoginRequest,
} from '../services/authService';

export type UserRole =
  | 'SUPER_ADMIN'
  | 'SHOP_OWNER'
  | 'EMPLOYEE'
  | 'CASHIER'
  | 'INVENTORY_MANAGER'
  | 'SALES_MANAGER'
  | 'PURCHASE_MANAGER'
  | 'ACCOUNTANT'
  | 'CUSTOMER';

export interface AuthUser extends Omit<ServiceAuthUser, 'role'> {
  role: UserRole;
}

export interface AuthContextValue {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (payload: LoginRequest) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const isLoggingOutRef = useRef(false);

  const login = useCallback(async (payload: LoginRequest) => {
    setIsLoading(true);
    try {
      const response = await loginRequest(payload);
      setApiAccessToken(response.token);
      setAccessToken(response.token);
      setRefreshToken(response.refreshToken);
      setUser(response.user as AuthUser);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const logout = useCallback(async () => {
    if (isLoggingOutRef.current) {
      return;
    }

    isLoggingOutRef.current = true;
    const tokenToRevoke = accessToken;
    const refreshToRevoke = refreshToken;

    setApiAccessToken(null);
    setAccessToken(null);
    setRefreshToken(null);
    setUser(null);
    setIsLoading(true);

    try {
      if (tokenToRevoke) {
        await logoutRequest(
          tokenToRevoke,
          refreshToRevoke ? { refreshToken: refreshToRevoke } : {}
        );
      }
    } catch {
      // Clear local authenticated state even if the network/API call fails
    } finally {
      isLoggingOutRef.current = false;
      setIsLoading(false);
    }
  }, [accessToken, refreshToken]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isAuthenticated: user !== null,
      isLoading,
      login,
      logout,
    }),
    [user, isLoading, login, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
