import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  AdminMessage,
  AdminMessagePage,
  AdminThreadPage,
  AdminUser,
  AdminUserPage,
  BanRequest,
  UserBanState,
} from './admin.types';

@Injectable({ providedIn: 'root' })
export class AdminApi {
  private readonly http = inject(HttpClient);

  searchUsers(query: string, page: number, pageSize: number): Observable<AdminUserPage> {
    let params = new HttpParams().set('page', page).set('pageSize', pageSize);
    const trimmed = query.trim();

    if (trimmed !== '') params = params.set('query', trimmed);

    return this.http.get<AdminUserPage>(usersUrl(), { params });
  }

  user(userId: string): Observable<AdminUser> {
    return this.http.get<AdminUser>(userUrl(userId));
  }

  ban(userId: string, request: BanRequest): Observable<UserBanState> {
    return this.http.post<UserBanState>(`${userUrl(userId)}/ban`, request);
  }

  unban(userId: string): Observable<UserBanState> {
    return this.http.post<UserBanState>(`${userUrl(userId)}/unban`, null);
  }

  messages(userId: string, page: number): Observable<AdminMessagePage> {
    return this.http.get<AdminMessagePage>(`${userUrl(userId)}/messages`, {
      params: new HttpParams().set('page', page),
    });
  }

  postMessage(userId: string, text: string, isWarning: boolean): Observable<AdminMessage> {
    return this.http.post<AdminMessage>(`${userUrl(userId)}/messages`, { text, isWarning });
  }

  markRead(userId: string, seenAt: string): Observable<void> {
    return this.http.put<void>(`${userUrl(userId)}/read`, { seenAt });
  }

  threads(page: number): Observable<AdminThreadPage> {
    return this.http.get<AdminThreadPage>(`${environment.apiUrl}/admin/threads`, {
      params: new HttpParams().set('page', page),
    });
  }
}

function usersUrl(): string {
  return `${environment.apiUrl}/admin/users`;
}

function userUrl(userId: string): string {
  return `${usersUrl()}/${encodeURIComponent(userId)}`;
}
