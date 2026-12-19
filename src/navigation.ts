export type RootStackParamList = {
  Main: undefined
  Show: { id: string }
  /** queue is a fixed replay list; without it the player follows the series. */
  Watch: {
    id: number
    queue?: number[]
    fullscreen?: boolean
    startAt?: number
    /** Set when the immersive feed opened this player: the episode and
     *  position to hand back to that feed when the screen closes. */
    workId?: string
  }
  /** A page declared by an installed experience package. */
  ExtPage: { owner: string; page: string; folder?: string }
  /** The extension centre, reachable from the tab bar and from "Me". */
  Extensions: undefined
  /** Watch history, contributed by the history package. */
  History: { filter?: 'all' | 'today' | 'yesterday' | 'earlier' } | undefined
  // Settings is a hub; each row opens one of these, so a new group is a screen
  // and a row rather than another card stacked onto one long page.
  SettingsPlayback: undefined
  SettingsAppearance: undefined
  SettingsServer: undefined
  SettingsAbout: undefined
  SettingsAdvanced: undefined
  SettingsWorkspace: undefined
}

/**
 * The tab bar is whatever the installed packages ask for, so tab routes are
 * named by the package's tab key rather than by a fixed list.
 */
export type TabParamList = Record<string, undefined>
