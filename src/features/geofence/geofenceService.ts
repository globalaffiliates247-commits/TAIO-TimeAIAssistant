'use client';

import { Capacitor } from '@capacitor/core';
import { TAIONative } from '../native';
import type { SavedPlace } from '../../types';

export const MAX_GEOFENCE_REGIONS = 20;
export const MIN_GEOFENCE_RADIUS_METERS = 100;

export function isGeofenceSupportedPlatform(): boolean {
  if (typeof window === 'undefined') return false;
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios';
}

export async function getCurrentCoordinates(): Promise<{ latitude: number; longitude: number; accuracy?: number }> {
  if (isGeofenceSupportedPlatform()) {
    try {
      const res = await TAIONative.getCurrentPosition();
      if (typeof res?.latitude === 'number' && typeof res?.longitude === 'number') {
        return res;
      }
    } catch {
      // Fallback to Web Geolocation API if native cached location is not yet ready
    }
  }

  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Geolocation unavailable'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          latitude: Number(pos.coords.latitude.toFixed(6)),
          longitude: Number(pos.coords.longitude.toFixed(6)),
          accuracy: pos.coords.accuracy,
        });
      },
      (err) => reject(err),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  });
}

export async function requestGeofencePermissionIfNeeded(): Promise<{ granted: boolean; status: string }> {
  if (!isGeofenceSupportedPlatform()) {
    return { granted: false, status: 'unsupported' };
  }
  try {
    return await TAIONative.requestGeofencePermission();
  } catch {
    return { granted: false, status: 'error' };
  }
}

export async function registerPlaceRegion(place: SavedPlace): Promise<{ ok: boolean; error?: string }> {
  if (!isGeofenceSupportedPlatform()) {
    return { ok: false, error: 'unsupported' };
  }
  if (typeof place.latitude !== 'number' || typeof place.longitude !== 'number') {
    return { ok: false, error: 'missing_coordinates' };
  }
  try {
    return await TAIONative.registerGeofence({
      id: place.id,
      name: place.name,
      radiusMeters: Math.max(MIN_GEOFENCE_RADIUS_METERS, place.radiusMeters || 150),
      latitude: place.latitude,
      longitude: place.longitude,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, error: msg };
  }
}

export async function removePlaceRegion(placeId: string): Promise<void> {
  if (!isGeofenceSupportedPlatform()) return;
  try {
    await TAIONative.removeGeofence({ id: placeId });
  } catch {
    // Ignore cleanup errors
  }
}

export function subscribeGeofenceEvents(
  handler: (data: { placeId: string; event: 'arrive' | 'leave' }) => void
): () => void {
  if (!isGeofenceSupportedPlatform()) {
    return () => {};
  }
  let removed = false;
  let listenerHandle: { remove: () => Promise<void> } | null = null;

  TAIONative.addListener('geofenceEvent', (data) => {
    if (!removed && data && data.placeId && (data.event === 'arrive' || data.event === 'leave')) {
      handler(data);
    }
  })
    .then((handle) => {
      if (removed) {
        handle.remove().catch(() => {});
      } else {
        listenerHandle = handle;
      }
    })
    .catch(() => {});

  return () => {
    removed = true;
    listenerHandle?.remove().catch(() => {});
  };
}
