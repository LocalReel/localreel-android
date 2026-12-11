/**
 * The app speaks the phone's language by default.
 *
 * Settings can pin English or Chinese, but the initial choice is whatever the
 * device says, so a Chinese phone opens in Chinese instead of English. The
 * dictionaries are flat and `en` is the source of truth for the key type: a key
 * added there without a Chinese sentence is a compile error.
 */
export type Locale = 'en' | 'zh'
export type LanguagePreference = 'system' | Locale

const en = {
  'common.cancel': 'Cancel',
  'common.retry': 'Try again',
  'common.back': 'Back',
  'common.close': 'Close',
  'common.episodesOne': '1 episode',
  'common.episodesMany': '{count} episodes',
  'common.loading': 'Loading…',

  'greeting.late': 'Late night, then.',
  'greeting.morning': 'Good morning.',
  'greeting.afternoon': 'Good afternoon.',
  'greeting.evening': 'Good evening.',

  'connect.kicker': 'YOUR OWN SCREENING ROOM',
  'connect.title': 'Your library,\nin your pocket.',
  'connect.body':
    'Sign in to LocalReel on the same Wi-Fi. Playback, progress and favourites stay on your own machine.',
  'connect.server': 'Server address',
  'connect.username': 'Username',
  'connect.password': 'Password',
  'connect.serverHint': 'Shown in LocalReel → Console → Settings.',
  'connect.connect': 'Connect',
  'connect.note':
    'This app talks only to your LocalReel server. There is no cloud, no account with us and nothing to upload.',
  'connect.fillAll': 'Fill in the server address and your account.',
  'connect.code': 'Pairing code',
  'connect.codeHint': 'The console shows this next to the QR code. Eight characters.',
  'connect.fillCode': 'Fill in the server address and the pairing code.',
  'connect.pairAction': 'Pair',
  'connect.useCode': 'Has a pairing code from the console?',
  'connect.usePassword': 'Sign in with a username and password instead',
  'connect.unreachable': 'Could not reach the server.',
  'connect.scan': 'Scan the QR code instead',
  'connect.scanKicker': 'PAIRING',
  'connect.scanTitle': 'Point at the code',
  'connect.scanHint': 'The console shows this QR code next to the address a phone can use.',
  'connect.scanAsk': 'Reading the pairing code uses the camera. Nothing is uploaded.',
  'connect.scanAllow': 'Allow the camera',
  'connect.scanDenied': 'Camera access is off. Type the address and the code instead.',
  'connect.scanOpenSettings': 'Open settings',
  'connect.scanTypeInstead': 'Type the code instead',
  'connect.scanBad': 'That is not a LocalReel pairing code.',
  'flow.retry': 'Tap to try again',
  'flow.cannotReach':
    'Could not reach {address}. The server may not be running, or its address has changed — the console shows the current one under Settings → Devices.',
  'connect.rejected': 'The server rejected that sign-in. Check the username and password.',
  'nav.home': 'Home',
  'nav.library': 'Library',
  'nav.flow': 'Flow',
  'nav.settings': 'Settings',
  'error.addressRequired': 'Enter the address shown in LocalReel.',
  'error.addressInvalid': 'Use an address like http://192.168.1.20:3001',
  'error.timeout': 'The server did not answer in time.',
  'error.serverUnreachable': 'The server is unreachable.',
  'error.prepare': 'This file could not be prepared.',
  'error.prepareTimeout': 'The server is taking too long to prepare this file.',
  'error.prepareFailed': 'The server could not prepare this file.',
  'common.untitled': 'Untitled',

  'home.readyOne': '1 thing ready from your own library.',
  'home.readyMany': '{count} things ready from your own library.',
  'home.readyEmpty': 'Your own library, on your own network.',
  'home.continueKicker': 'PICK UP WHERE YOU LEFT OFF',
  'home.continueTitle': 'Continue watching',
  'home.seriesKicker': 'ONE FOLDER, ONE SHOW',
  'home.seriesTitle': 'Series',
  'home.moreKicker': 'FROM THE LIBRARY',
  'home.moreTitle': 'More to watch',
  'home.emptyTitle': 'Nothing here yet',
  'home.emptyBody':
    'Add a folder in the LocalReel console and run a scan; the library fills itself.',
  'home.continueWatching': 'CONTINUE WATCHING',
  'home.startHere': 'START HERE',
  'home.continue': 'Continue',
  'home.play': 'Play',
  'home.loadError': 'Could not load the library.',

  'library.title': 'Library',
  'library.countOne': '1 item on this server.',
  'library.countMany': '{count} items on this server.',
  'library.countEmpty': 'Every file the server has indexed.',
  'library.search': 'Search title, filename or path',
  'library.all': 'All',
  'library.continuing': 'Continue',
  'library.saved': 'Saved',
  'library.noMatches': 'No matches',
  'library.empty': 'The library is empty',
  'library.differentSearch': 'Try a different search or filter.',
  'library.emptyBody':
    'Add a source in the LocalReel console, run a scan, and your files appear here.',
  'library.loadingMore': 'Loading more…',
  'library.loadError': 'Could not load the library.',

  'flow.unmuteFeed': 'Unmute feed',
  'flow.muteFeed': 'Mute feed',
  'flow.emptyBody':
    'Add a source and scan it in the LocalReel console; the feed fills itself.',
  'flow.playError': 'The feed could not load.',
  'flow.preparing': 'Preparing playback…',
  'flow.play': 'Play video',
  'flow.pause': 'Pause video',
  'flow.episode': 'EPISODE',
  'flow.rate': '{rate}× speed',
  'flow.fromLibrary': 'FROM YOUR LIBRARY',
  'flow.like': 'Like',
  'flow.liked': 'Liked',
  'flow.save': 'Save',
  'flow.saved': 'Saved',

  'show.notFound': 'Show not found',
  'show.notFoundBody': 'This series is no longer in the library.',
  'show.loadError': 'Could not load this show.',
  'show.episodes': 'Episodes',
  'show.inThisShow': '{count} in this show',
  'show.episodesKicker': '{count} EPISODES',
  'show.missing': 'missing',
  'show.episodeAria': 'Episode {number}',
  'show.continue': 'Continue',
  'show.progress': '{watched} watched · {percent}% complete',

  'watch.back': 'Back',
  'watch.loadError': 'Could not load this file.',
  'watch.loading': 'Loading…',
  'watch.preparing': 'Preparing playback…',
  'watch.failed': 'This file could not be prepared.',
  'watch.decoderFailed': 'The decoder could not play this file.',
  'watch.decoderHint': 'Try compatible mode from the previous screen, or the next episode.',
  'watch.finished': 'Finished',
  'watch.playAgain': 'Play again',
  'watch.play': 'Play',
  'watch.pause': 'Pause',
  'watch.mute': 'Mute',
  'watch.unmute': 'Unmute',
  'watch.next': 'Next episode',
  'watch.fullscreen': 'Fullscreen',
  'watch.tryCompatible': 'Try compatible mode',
  'watch.rate': 'Playback speed',
  'watch.volume': 'Volume',

  'settings.kicker': 'THIS DEVICE',
  'settings.title': 'Settings',
  'settings.note':
    'Playback, language and appearance live on this phone. Your library and account stay on the server.',
  'settings.server': 'Server',
  'settings.notConnected': 'Not connected',
  'settings.appearance': 'Appearance',
  'settings.cinema': 'Screening room',
  'settings.cinemaBody': 'Dark, warm, made for the couch.',
  'settings.daylight': 'Daylight',
  'settings.daylightBody': 'Light and warm, for a room with the curtains open.',
  'settings.accent': 'Accent',
  'settings.accentBody': '{name} draws the eye.',
  'settings.language': 'Language',
  'settings.languageBody': 'Follow the phone, or pin one language.',
  'settings.languageSystem': 'Phone language',
  'settings.languageEnglish': 'English',
  'settings.languageChinese': '中文',
  'settings.playback': 'Playback',
  'settings.muteFlow': 'Mute the Flow',
  'settings.muteFlowBody': 'The feed starts quiet; unmute from the feed’s top bar.',
  'settings.openMuted': 'Open the player muted',
  'settings.openMutedBody': 'The single-file player starts without sound.',
  'settings.autoNext': 'Play the next episode',
  'settings.autoNextBody': 'When a file ends, move to the next one in the series.',
  'settings.keepAwake': 'Keep the screen on',
  'settings.keepAwakeBody': 'Stop the phone dimming while a video is playing.',
  'settings.compatible': 'Compatible playback',
  'settings.compatibleBody':
    'Ask the server for HLS first. Slower to start, but survives phone browsers and decoders that dislike direct MP4.',
  'settings.about': 'About',
  'settings.aboutBody':
    'The Flow and settings borrow their shape from TikLocal’s LumaFold; the library, server and identity are LocalReel’s.',
  'settings.disconnect': 'Disconnect this phone',
  'settings.disconnectPrompt': 'Disconnect this phone?',
  'settings.disconnectBody':
    'The app will forget the server and its device token. The library stays where it is.',

  'settings.group.preferences': 'Preferences',
  'settings.group.application': 'Application',
  'settings.hub.playback': 'Muting, autoplay, keep-awake and compatible playback',
  'settings.hub.advanced': 'Disconnect and start over',
  'settings.advanced': 'Advanced',
  'settings.advancedNote':
    'Actions here change what this phone can reach. They are not undone from this page.',
  'settings.playbackNote': 'Playback settings apply to this phone; the library stays on the server.',
  'settings.appearanceNote': 'Theme, accent and language apply to this phone only.',
  'settings.theme': 'Theme',
  'settings.serverNote': 'The server this phone is paired with.',
  'settings.serverHint': 'To use another server, disconnect from Advanced and pair again.',
  'settings.aboutNote': 'What this build is, and what it owes.',
  'settings.aboutCredits': 'Credits',
  'settings.infoAddress': 'Address',
  'settings.infoAccount': 'Account',
  'settings.infoRole': 'Role',
  'settings.infoApp': 'App',
  'settings.infoVersion': 'Version',

  'accent.tungsten': 'Tungsten',
  'accent.mint': 'Mint',
  'accent.rose': 'Rose',
  'accent.steel': 'Steel',
} as const

export type MessageKey = keyof typeof en

const zh: Record<MessageKey, string> = {
  'common.cancel': '取消',
  'common.retry': '重试',
  'common.back': '返回',
  'common.close': '关闭',
  'common.episodesOne': '1 集',
  'common.episodesMany': '{count} 集',
  'common.loading': '加载中…',

  'greeting.late': '深夜了。',
  'greeting.morning': '早上好。',
  'greeting.afternoon': '下午好。',
  'greeting.evening': '晚上好。',

  'connect.kicker': '你的私人放映室',
  'connect.title': '你的片库，\n装进口袋。',
  'connect.body': '在同一个 Wi-Fi 下登录 LocalReel。播放、进度和收藏都留在你自己的机器上。',
  'connect.server': '服务器地址',
  'connect.username': '用户名',
  'connect.password': '密码',
  'connect.serverHint': '在 LocalReel → 控制台 → 设置里可以看到。',
  'connect.connect': '连接',
  'connect.note': '这个应用只和你的 LocalReel 服务器通信。没有云端、没有我们的账号，也不会上传任何东西。',
  'connect.fillAll': '请填写服务器地址和账号。',
  'connect.code': '配对码',
  'connect.codeHint': '控制台在二维码旁边显示这串码，八位。',
  'connect.fillCode': '请填写服务器地址和配对码。',
  'connect.pairAction': '配对',
  'connect.useCode': '控制台给了配对码？用它登录',
  'connect.usePassword': '改用用户名和密码登录',
  'connect.unreachable': '无法连接到服务器。',
  'connect.scan': '扫描二维码配对',
  'connect.scanKicker': '配对',
  'connect.scanTitle': '对准二维码',
  'connect.scanHint': '控制台会在手机可用的地址旁显示这个二维码。',
  'connect.scanAsk': '读取配对码要用相机，不会上传任何画面。',
  'connect.scanAllow': '允许使用相机',
  'connect.scanDenied': '相机权限已关闭，请手动填写地址和配对码。',
  'connect.scanOpenSettings': '打开系统设置',
  'connect.scanTypeInstead': '改为手动输入',
  'connect.scanBad': '这不是 LocalReel 的配对二维码。',
  'flow.retry': '点击重试',
  'flow.cannotReach':
    '连不上 {address}。服务器可能没有运行，或者地址已经变了——控制台「设置 → 设备」页能看到当前地址。',
  'connect.rejected': '服务器拒绝了这次登录，请检查用户名和密码。',
  'nav.home': '首页',
  'nav.library': '片库',
  'nav.flow': '短视频',
  'nav.settings': '设置',
  'error.addressRequired': '请填写服务器地址。',
  'error.addressInvalid': '请使用类似 http://192.168.1.20:3001 的地址',
  'error.timeout': '服务器没有及时应答。',
  'error.serverUnreachable': '无法连接到服务器。',
  'error.prepare': '这个文件无法准备播放。',
  'error.prepareTimeout': '服务器准备这个文件用了太久。',
  'error.prepareFailed': '服务器无法准备这个文件。',
  'common.untitled': '未命名',

  'home.readyOne': '你的片库里已有 1 个内容。',
  'home.readyMany': '你的片库里已有 {count} 个内容。',
  'home.readyEmpty': '你的片库，在你自己的网络里。',
  'home.continueKicker': '接着上次看',
  'home.continueTitle': '继续观看',
  'home.seriesKicker': '一个文件夹，一部剧',
  'home.seriesTitle': '剧集',
  'home.moreKicker': '来自片库',
  'home.moreTitle': '更多可看',
  'home.emptyTitle': '这里还没有内容',
  'home.emptyBody': '在 LocalReel 控制台添加文件夹并扫描，片库会自动填满。',
  'home.continueWatching': '继续观看',
  'home.startHere': '从这里开始',
  'home.continue': '继续',
  'home.play': '播放',
  'home.loadError': '片库加载失败。',

  'library.title': '媒体库',
  'library.countOne': '这台服务器上有 1 个条目。',
  'library.countMany': '这台服务器上有 {count} 个条目。',
  'library.countEmpty': '服务器已索引的全部文件。',
  'library.search': '搜索标题、文件名或路径',
  'library.all': '全部',
  'library.continuing': '继续',
  'library.saved': '收藏',
  'library.noMatches': '没有匹配',
  'library.empty': '媒体库是空的',
  'library.differentSearch': '换个搜索词或筛选条件试试。',
  'library.emptyBody': '在 LocalReel 控制台添加来源并扫描，文件就会出现在这里。',
  'library.loadingMore': '正在加载更多…',
  'library.loadError': '媒体库加载失败。',

  'flow.unmuteFeed': '取消静音',
  'flow.muteFeed': '静音',
  'flow.emptyBody': '在 LocalReel 控制台添加来源并扫描，短视频流会自动填满。',
  'flow.playError': '短视频流加载失败。',
  'flow.preparing': '正在准备播放…',
  'flow.play': '播放视频',
  'flow.pause': '暂停视频',
  'flow.episode': '剧集',
  'flow.rate': '{rate} 倍速',
  'flow.fromLibrary': '来自你的片库',
  'flow.like': '喜欢',
  'flow.liked': '已喜欢',
  'flow.save': '收藏',
  'flow.saved': '已收藏',

  'show.notFound': '找不到这部剧',
  'show.notFoundBody': '这部剧已经不在片库里了。',
  'show.loadError': '剧集加载失败。',
  'show.episodes': '选集',
  'show.inThisShow': '本剧共 {count} 集',
  'show.episodesKicker': '共 {count} 集',
  'show.missing': '文件缺失',
  'show.episodeAria': '第 {number} 集',
  'show.continue': '继续播放',
  'show.progress': '已看 {watched} 集 · {percent}% 完成',

  'watch.back': '返回',
  'watch.loadError': '无法加载这个文件。',
  'watch.loading': '加载中…',
  'watch.preparing': '正在准备播放…',
  'watch.failed': '这个文件无法准备播放。',
  'watch.decoderFailed': '解码器无法播放这个文件。',
  'watch.decoderHint': '回到上一页试试兼容模式，或直接播放下一集。',
  'watch.finished': '播放结束',
  'watch.playAgain': '重新播放',
  'watch.play': '播放',
  'watch.pause': '暂停',
  'watch.mute': '静音',
  'watch.unmute': '取消静音',
  'watch.next': '下一集',
  'watch.fullscreen': '全屏',
  'watch.tryCompatible': '试试兼容模式',
  'watch.rate': '播放倍速',
  'watch.volume': '音量',

  'settings.kicker': '这台设备',
  'settings.title': '设置',
  'settings.note': '播放、语言和外观设置保存在这台手机上。片库和账号仍在服务器上。',
  'settings.server': '服务器',
  'settings.notConnected': '未连接',
  'settings.appearance': '外观',
  'settings.cinema': '放映室',
  'settings.cinemaBody': '深色、温暖，适合窝在沙发上看。',
  'settings.daylight': '日光',
  'settings.daylightBody': '明亮的暖色，适合拉开窗帘的房间。',
  'settings.accent': '强调色',
  'settings.accentBody': '{name}，一眼就能看到。',
  'settings.language': '语言',
  'settings.languageBody': '跟随手机，或固定一种语言。',
  'settings.languageSystem': '跟随手机',
  'settings.languageEnglish': 'English',
  'settings.languageChinese': '中文',
  'settings.playback': '播放',
  'settings.muteFlow': '短视频流默认静音',
  'settings.muteFlowBody': '短视频流打开时是安静的；在顶部栏取消静音。',
  'settings.openMuted': '播放器默认静音',
  'settings.openMutedBody': '单文件播放器打开时不发声。',
  'settings.autoNext': '自动播放下一集',
  'settings.autoNextBody': '一个文件播完后，自动接着同剧集的下一集。',
  'settings.keepAwake': '保持屏幕常亮',
  'settings.keepAwakeBody': '视频播放时不让手机自动息屏。',
  'settings.compatible': '兼容播放',
  'settings.compatibleBody': '先向服务器请求 HLS。启动稍慢，但能在不喜欢直连 MP4 的手机浏览器和解码器上播放。',
  'settings.about': '关于',
  'settings.aboutBody': '短视频流与设置布局参考了 TikLocal 的 LumaFold；片库、服务器与品牌属于 LocalReel。',
  'settings.disconnect': '断开这台手机',
  'settings.disconnectPrompt': '断开这台手机？',
  'settings.disconnectBody': '应用会忘记服务器和设备令牌。片库仍保留在原处。',

  'settings.group.preferences': '偏好',
  'settings.group.application': '应用',
  'settings.hub.playback': '静音、自动下一集、常亮与兼容播放',
  'settings.hub.advanced': '断开连接、重新开始',
  'settings.advanced': '高级',
  'settings.advancedNote': '这里的操作会改变这台手机能连到哪里，且不能在本页撤销。',
  'settings.playbackNote': '播放设置只作用于这台手机；片库仍在服务器上。',
  'settings.appearanceNote': '主题、强调色和语言只影响这台手机。',
  'settings.theme': '主题',
  'settings.serverNote': '这台手机配对的服务器。',
  'settings.serverHint': '要换一台服务器，请到「高级」断开后重新配对。',
  'settings.aboutNote': '这个构建是什么，以及它欠了谁。',
  'settings.aboutCredits': '致谢',
  'settings.infoAddress': '地址',
  'settings.infoAccount': '账号',
  'settings.infoRole': '角色',
  'settings.infoApp': '应用',
  'settings.infoVersion': '版本',

  'accent.tungsten': '钨黄',
  'accent.mint': '薄荷',
  'accent.rose': '玫瑰',
  'accent.steel': '钢蓝',
}

/**
 * Exported for the parity test: both dictionaries must name the same keys with
 * the same placeholders. The type system enforces the key set, but a `{}` with
 * different names inside it, or an empty string, compiles happily and ships.
 */
export const dictionaries: Record<Locale, Record<MessageKey, string>> = { en, zh }

let active: Locale = 'en'

/**
 * The phone's language, once, without asking anyone to pick it.
 *
 * `Intl` follows the system locale on Hermes, so this needs no native module and
 * stays testable under Node (which has the same API). A device that reports a
 * Chinese tag — zh-CN, zh-TW, zh-Hans — gets Chinese; everything else English.
 */
export function deviceLocale(): Locale {
  try {
    const tag = new Intl.DateTimeFormat().resolvedOptions().locale ?? ''
    return tag.toLowerCase().startsWith('zh') ? 'zh' : 'en'
  } catch {
    return 'en'
  }
}

export function resolveLocale(preference: LanguagePreference): Locale {
  return preference === 'system' ? deviceLocale() : preference
}

/** Set by the provider before it renders children, so plain `t()` stays in sync. */
export function applyLocale(locale: Locale): void {
  active = locale
}

export function currentLocale(): Locale {
  return active
}

export function t(key: MessageKey, params?: Record<string, string | number>): string {
  const message = dictionaries[active][key] ?? dictionaries.en[key] ?? key
  if (!params) return message
  return message.replace(/\{(\w+)\}/g, (match, name: string) =>
    params[name] != null ? String(params[name]) : match,
  )
}