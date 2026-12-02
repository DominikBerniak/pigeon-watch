import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface AdminThread {
  id: string;
  lastMessageAt: string;
  hasUnread: boolean;
  unacknowledgedWarningCount: number;
}

export interface AdminMessage {
  id: string;
  text: string;
  createdAt: string;
  isFromAdmin: boolean;
  isWarning: boolean;
  acknowledgedAt: string | null;
}

export interface AdminMessagePage {
  items: AdminMessage[];
  totalCount: number;
}

@Injectable({ providedIn: 'root' })
export class ModerationApi {
  private readonly http = inject(HttpClient);

  thread(): Observable<AdminThread> {
    return this.http.get<AdminThread>(adminThreadUrl());
  }

  messages(page: number): Observable<AdminMessagePage> {
    return this.http.get<AdminMessagePage>(`${adminThreadUrl()}/messages`, {
      params: new HttpParams().set('page', page),
    });
  }

  reply(text: string): Observable<AdminMessage> {
    return this.http.post<AdminMessage>(`${adminThreadUrl()}/messages`, { text });
  }

  markRead(seenAt: string): Observable<void> {
    return this.http.put<void>(`${adminThreadUrl()}/read`, { seenAt });
  }

  acknowledge(messageId: string): Observable<AdminMessage> {
    return this.http.post<AdminMessage>(
      `${adminThreadUrl()}/messages/${encodeURIComponent(messageId)}/acknowledge`,
      null,
    );
  }
}

function adminThreadUrl(): string {
  return `${environment.apiUrl}/admin-thread`;
}
