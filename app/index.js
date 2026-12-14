import './polyfill'
import { registerWidgetTaskHandler } from 'react-native-android-widget'
import { widgetTaskHandler } from './widgets/task-handler'
import 'expo-router/entry'

// Home-screen widgets (app.json plugin react-native-android-widget): rendered headless by this handler.
registerWidgetTaskHandler(widgetTaskHandler)
