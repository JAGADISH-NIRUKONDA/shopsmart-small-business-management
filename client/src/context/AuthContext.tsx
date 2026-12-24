import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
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

  const login = useCallback(async (payload: LoginRequest) => {
    setIsLoading(true);
    try {
      const response = await loginRequest(payload);
      setAccessToken(response.token);
      setRefreshToken(response.refreshToken);
      setUser(response.user as AuthUser);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const logout = useCallback(async () => {
    setIsLoading(true);
    try {
      if (accessToken) {
        await logoutRequest(
          accessToken,
          refreshToken ? { refreshToken } : {}
        );
      }
    } finally {
      setAccessToken(null);
      setRefreshToken(null);
      setUser(null);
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
