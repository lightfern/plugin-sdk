# The sandbox

A view runs in a sandboxed iframe, in the desktop app and on a [link](guide.md#on-a-link). Browser
APIs work as in any web page, except for what's below.

## What's blocked

- **Native dialogs.** `alert`, `confirm` and `prompt` do nothing. Draw dialogs yourself.
- **Forms.** A `<form>` doesn't submit. Act on a button's `onClick` instead.
- **Remote and inline scripts.** Only the app's bundled code and its declared `dependencies` run.
  Inline styles are fine, so CSS-in-JS libraries work.
- **WebSockets.** Share live state through server code; see [Multiplayer](multiplayer.md).
- **Files and rooms.** A view reaches them only through [server code](server.md).
- **Geolocation.**
- **In a shared folder's file list:** reading the clipboard, the camera and the microphone. Apps
  opened there share one site, so a grant to one would reach them all. An app shared from its own
  folder runs at its own address, and gets them.

## Network

`fetch` reaches only the origins in `network_permissions`, and every request is cross-origin, so it
sends no cookies. An API must allow cross-origin requests: most built for browsers do, and some,
like Notion's, don't. Authenticate with a token the app holds, such as a key the person pasted into
its settings.

## Storage

`localStorage`, `sessionStorage`, IndexedDB and the Cache API work, and each app's storage is its
own. What a view keeps there:

- Stays on the device, separately for the desktop app, the app's address in each browser, and a
  shared folder's file list.
- Lasts when the app is published again. A copy of the app starts empty.
- Can be cleared at any time, by the person or the browser: Safari clears it after 7 days without a
  visit. Treat it as a cache.

Keep anything that must last, or should follow the person to another device, in files through
[server code](server.md). Don't use cookies: other apps can set cookies that yours receives. On a
link, an app published before December 2026 gets storage once it's published again.

## Background workers

Create a worker from a blob URL of code bundled with the app, and never from a network response:

```ts
const worker = new Worker(URL.createObjectURL(new Blob([source], { type: "text/javascript" })));
```

## Camera and microphone

Declare `camera` or `microphone` in the manifest's `permissions`. Without it, `getUserMedia`
rejects. The first time, macOS asks the person to allow Lightfern in the desktop app, and the
browser asks on a link.

## Motion sensors

`devicemotion` and `deviceorientation` events work. On an iPhone or iPad, call
`DeviceMotionEvent.requestPermission()` from a tap's handler, before it awaits anything. Macs have
no motion sensors, so keep the view usable without them.

## Opening links

On desktop, `window.open(url)` and links to `http`, `https` and `mailto` URLs open in the person's
default browser. On a link, they open a new tab.

## Keyboard shortcuts

On desktop, a key your view doesn't handle reaches Lightfern, so its shortcuts keep working. Call
`event.preventDefault()` to keep a key for your view.

## Trackpad swipes

In the Mac app, a two-finger sideways swipe your view doesn't use goes Back or Forward in the tab.
Content that scrolls sideways keeps the swipe until it reaches its edge. If your view handles
`wheel` itself, to pan a canvas for example, call `event.preventDefault()` on each event it uses to
keep the swipe. This works in React's `onWheel` too.

## Text selection

On desktop, text selected in a view is offered to Lightfern's assistant as context. Use
`user-select: none` on labels and toolbars.
