import { apiService, normalizeApiError } from './api';

export interface AuthUser {
  userId?: string;
  _id?: string;
  name: string;
  email: string;
  phone?: string;
  role: string;
  shopId?: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface LoginResponse {
  token: string;
  refreshToken: string;
  user: AuthUser;
}

export interface LogoutRequest {
  refreshToken?: string;
}

export interface LogoutResponse {
  message: string;
}

export interface ProfileResponse {
  user: AuthUser;
}

export async function login(payload: LoginRequest): Promise<LoginResponse> {
  try {
    return await apiService.post<LoginResponse, LoginRequest>(
      '/auth/login',
      payload
    );
  } catch (error) {
    throw normalizeApiError(error);
  }
}

export async function logout(
  accessToken: string,
  payload: LogoutRequest = {}
): Promise<LogoutResponse> {
  try {
    return await apiService.post<LogoutResponse, LogoutRequest>(
      '/auth/logout',
      payload,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      }
    );
  } catch (error) {
    throw normalizeApiError(error);
  }
}

export async function getProfile(accessToken: string): Promise<ProfileResponse> {
  try {
    return await apiService.get<ProfileResponse>('/auth/profile', {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
  } catch (error) {
    throw normalizeApiError(error);
  }
}
