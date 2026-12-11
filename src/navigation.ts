export type RootStackParamList = {
  Main: undefined
  Show: { id: string }
  Watch: { id: number }
  // Settings is a hub; each row opens one of these, so a new group is a screen
  // and a row rather than another card stacked onto one long page.
  SettingsPlayback: undefined
  SettingsAppearance: undefined
  SettingsServer: undefined
  SettingsAbout: undefined
  SettingsAdvanced: undefined
}

export type TabParamList = {
  Home: undefined
  Library: undefined
  Flow: undefined
  Settings: undefined
}
