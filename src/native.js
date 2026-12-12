// 原生外掛 NativeBridge（見 android-res/java/NativeBridgePlugin.java）
import { registerPlugin, Capacitor } from '@capacitor/core';

export const NativeBridge = registerPlugin('NativeBridge');
export const isNative = Capacitor.isNativePlatform();
export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev';
