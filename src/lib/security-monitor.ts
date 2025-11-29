import { secureLogger } from './secure-logger';
import { generateSecureIdentifier } from './secure-random';
/**
 * Runtime Security Monitoring for Keeta Wallet Extension
 *
 * This module provides runtime security monitoring capabilities including:
 * - Suspicious activity detection
 * - Rate limiting for sensitive operations
 * - Security event logging
 * - Real-time threat detection
 */

export interface SecurityEvent {
  id: string;
  timestamp: number;
  type: SecurityEventType;
  severity: 'low' | 'medium' | 'high' | 'critical';
  description: string;
  data?: { [key: string]: unknown };
  userId?: string;
  sessionId?: string;
}

export type SecurityEventType =
  | 'suspicious_activity'
  | 'rate_limit_exceeded'
  | 'unauthorized_access'
  | 'malicious_input'
  | 'session_compromise'
  | 'network_anomaly'
  | 'privilege_escalation';

export interface SecurityMetrics {
  totalEvents: number;
  // eslint-disable-next-line @typescript-eslint/consistent-indexed-object-style -- Union type cannot be used as index signature
  eventsByType: Partial<Record<SecurityEventType, number>>;
  eventsBySeverity: { [key: string]: number };
  averageEventsPerHour: number;
  lastEventTimestamp: number;
}

class SecurityMonitor {
  private events: SecurityEvent[] = [];
  private maxEvents = 1000; // Keep only last 1000 events
  private rateLimits = new Map<string, { count: number; windowStart: number; limit: number }>();
  private suspiciousPatterns = [
    /<script/i,
    /javascript:/i,
    /vbscript:/i,
    /onload/i,
    /onerror/i,
    /eval\(/i,
    /setTimeout.*function/i,
    /setInterval.*function/i
  ];

  /**
   * Log a security event
   */
  logEvent(
    type: SecurityEventType,
    severity: SecurityEvent['severity'],
    description: string,
    data?: { [key: string]: unknown }
  ): SecurityEvent {
    // CRITICAL: Only log actual security threats, never user activity
    // Filter out any events that could reveal user behavior patterns

    const userActivityPatterns = [
      /adding/i, /removing/i, /sending/i, /export/i, /import/i, /delete/i,
      /creating/i, /updating/i, /saving/i, /loading/i, /processing/i,
      /transaction/i, /balance/i, /transfer/i, /unlock/i, /lock/i,
      /user action/i, /security logger/i
    ];

    const isUserActivity = userActivityPatterns.some(pattern => pattern.test(description));
    if (isUserActivity) {
      // Never log user activity patterns
      return({
        id: 'filtered',
        timestamp: Date.now(),
        type: 'suspicious_activity',
        severity: 'low',
        description: 'Filtered user activity logging attempt',
        data: { originalDescription: description }
      });
    }

    const event: SecurityEvent = {
      id: this.generateEventId(),
      timestamp: Date.now(),
      type,
      severity,
      description,
      data
    };

    this.events.push(event);

    // Keep only the last maxEvents
    if (this.events.length > this.maxEvents) {
      this.events = this.events.slice(-this.maxEvents);
    }

    // Only log actual security threats, not user actions
    if (severity === 'critical' || severity === 'high') {
      secureLogger.error(`CRITICAL SECURITY EVENT [${type}]: ${description}`, event.data ?? {});
    }

    // Check for immediate response actions
    this.handleSecurityEvent(event);

    return(event);
  }

  /**
   * Check if input contains suspicious patterns
   */
  checkSuspiciousInput(input: string): boolean {
    return(this.suspiciousPatterns.some(pattern => pattern.test(input)));
  }

  /**
   * Check rate limiting for an operation
   */
  checkRateLimit(key: string, limit: number, windowMs: number = 60000): boolean {
    const now = Date.now();
    const rateLimit = this.rateLimits.get(key);

    if (!rateLimit || now - rateLimit.windowStart > windowMs) {
      this.rateLimits.set(key, { count: 1, windowStart: now, limit });
      return(true);
    }

    if (rateLimit.count >= limit) {
      this.logEvent(
        'rate_limit_exceeded',
        'medium',
        `Rate limit exceeded for operation: ${key}`,
        { key, limit, windowMs }
      );
      return(false);
    }

    rateLimit.count++;
    return(true);
  }

  /**
   * Get security metrics
   */
  getMetrics(): SecurityMetrics {
    const now = Date.now();
    const oneHourAgo = now - (60 * 60 * 1000);

    // Filter out user activity events, only count actual security threats
    const securityThreats = this.events.filter(event =>
      !event.description.toLowerCase().includes('user action') &&
      !event.description.toLowerCase().includes('security logger') &&
      event.severity !== 'low'
    );

    const recentThreats = securityThreats.filter(e => e.timestamp > oneHourAgo);

    // eslint-disable-next-line @typescript-eslint/consistent-indexed-object-style -- Union type cannot be used as index signature
    const eventsByType: Partial<Record<SecurityEventType, number>> = {};
    const eventsBySeverity: { [key: string]: number } = {};

    for (const event of securityThreats) {
      const currentTypeCount = eventsByType[event.type] ?? 0;
      eventsByType[event.type] = currentTypeCount + 1;
      const currentSeverityCount = eventsBySeverity[event.severity] ?? 0;
      eventsBySeverity[event.severity] = currentSeverityCount + 1;
    }

    return({
      totalEvents: securityThreats.length,
      eventsByType,
      eventsBySeverity,
      averageEventsPerHour: recentThreats.length,
      lastEventTimestamp: securityThreats.length > 0 ? Math.max(...securityThreats.map(e => e.timestamp)) : 0
    });
  }

  /**
   * Get recent security events
   */
  getRecentEvents(limit: number = 50): SecurityEvent[] {
    // Filter out user activity events, only return actual security threats
    const securityThreats = this.events.filter(event =>
      !event.description.toLowerCase().includes('user action') &&
      !event.description.toLowerCase().includes('security logger') &&
      event.severity !== 'low'
    );

    return(securityThreats.slice(-limit));
  }

  /**
   * Clear all security events (for testing or reset)
   */
  clearEvents(): void {
    this.events = [];
    this.rateLimits.clear();
  }

  private generateEventId(): string {
    return(generateSecureIdentifier('sec', 12));
  }

  private handleSecurityEvent(event: SecurityEvent): void {
    // Handle critical security events
    if (event.severity === 'critical') {
      // In a real implementation, this might trigger immediate actions like:
      // - Session termination
      // - Alert notifications
      // - IP blocking
      // - Admin notifications
      secureLogger.error('CRITICAL SECURITY EVENT:', event);
    }
  }
}

// Global security monitor instance
export const securityMonitor = new SecurityMonitor();
