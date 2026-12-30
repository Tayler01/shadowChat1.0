import { registerAndroidNotificationResponses } from './src/lib/notifications/androidResponses';
import './src/lib/notifications/background';
registerAndroidNotificationResponses();
require('expo-router/entry');
