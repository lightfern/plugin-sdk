// What a running view receives from the host. Every path here is relative to the
// activation root (POSIX, `""` = the root itself); the host never hands the plugin
// an absolute filesystem path, and every operation is brokered and permission-checked
// on the other side of the RPC channel.

import type {
  CurrentUser,
  FileChange,
  FileEncoding,
  FileEntry,
  Peer,
  WidgetInstance,
} from "./protocol";

export interface FileWriteOptions {
  /**
   * Overwrite an existing file at the path. Defaults to `false`: writing to a path
   * already taken by a file rejects instead of clobbering it. Set `true` to replace
   * the file's contents. Creating a file at a free path works either way.
   */
  overwrite?: boolean;
}

export interface FilesApi {
  /**
   * Read a file by its path relative to the activation root. Defaults to UTF-8 text; pass
   * `"binary"` for the raw bytes of content a text decode would corrupt (an image, a PDF) —
   * wrap those in a `Blob` for an `<img>`, or let `useFileObjectUrl` do it. Requires `files.read`.
   */
  read(path: string): Promise<string>;
  read(path: string, encoding: "utf-8"): Promise<string>;
  read(path: string, encoding: "binary"): Promise<Uint8Array<ArrayBuffer>>;
  read(path: string, encoding: FileEncoding): Promise<string | Uint8Array<ArrayBuffer>>;
  /**
   * Write a file by its path relative to the activation root, creating it and any missing
   * parent folders. A string is written as UTF-8 text; pass a `Uint8Array` for binary
   * content — an image or PDF fetched from a permitted origin, e.g.
   * `new Uint8Array(await res.arrayBuffer())` — never a decoded string, which corrupts the
   * bytes. By default (`overwrite: false`) a path already taken by a file rejects; pass
   * `{ overwrite: true }` to replace its contents. Requires `files.write`.
   */
  write(
    path: string,
    content: string | Uint8Array,
    options?: FileWriteOptions
  ): Promise<void>;
  /** List a folder's entries by its path relative to the activation root ("" = the root). Requires `files.read`. */
  list(path: string): Promise<FileEntry[]>;
  /**
   * Move (or rename) the node at `from` to `to`, both relative to the activation root.
   * A rename is a move within the same folder. Missing parent folders of `to` are
   * created; a name already taken by a different node rejects. Requires `files.write`.
   */
  move(from: string, to: string): Promise<void>;
  /**
   * Delete the file or folder at `path` relative to the activation root. Folders are
   * removed with their contents. Deleting a path that doesn't exist is a no-op.
   * Requires `files.write`.
   */
  delete(path: string): Promise<void>;
  /**
   * Watch `path` (relative to the activation root, `""` = the root) for on-disk changes
   * made outside this view — the agent, another view, or the user editing the file. A
   * file path fires only for that file; a folder path fires for anything in its subtree,
   * including a descendant file's content changing. The listener receives the specific
   * `FileChange`; re-read from it to refresh. Your own writes come back as a `changed`,
   * so re-reading is safe but writing back unconditionally will loop. Returns an
   * unsubscribe. Requires `files.read`.
   */
  watch(path: string, listener: (change: FileChange) => void): () => void;
}

export const MAX_PRESENCE_BYTES = 8 * 1024;

export interface Room<Presence = unknown> {
  /** One entry per other person in the room. */
  readonly peers: readonly Peer<Presence>[];
  /** You, across all your views, including this one. */
  readonly me: Peer<Presence>;
  /** This view's ID, so you can find it in `me.views`. */
  readonly viewId: string;
  readonly connected: boolean;
  setPresence(presence: Presence | null): void;
  onPeersChange(listener: (peers: readonly Peer<Presence>[]) => void): () => void;
  onMeChange(listener: (me: Peer<Presence>) => void): () => void;
  onConnectedChange(listener: (connected: boolean) => void): () => void;
  leave(): void;
}

export interface MultiplayerApi {
  joinRoom<Presence = unknown>(name: string): Promise<Room<Presence>>;
}

export interface ViewContext {
  /** The app's code folder's file ID. */
  readonly pluginId: string;
  /**
   * The person using the view, as the app knows them, the same as `caller.user` in server code:
   * `null` until the view first reaches its server code. Before version 3, the signed-in Lightfern
   * account, or `null` while signed out.
   */
  readonly currentUser: CurrentUser | null;
  /** Subscribe to sign-in, sign-out, or user changes. Returns an unsubscribe. */
  onCurrentUserChange(listener: (user: CurrentUser | null) => void): () => void;
  /**
   * The opened node's path relative to the activation root: the file for a file view,
   * the folder for a folder view. A live value, not a snapshot — Lightfern keeps the view
   * mounted whenever the newly opened node routes to this same entry module, and updates
   * this in place, so read it fresh each time and subscribe with `onPathChange`.
   */
  readonly path: string;
  /**
   * The path that opens the app's `home` view: `""` from manifest version 3, the app folder
   * itself. Earlier versions get the code folder, relative to the activation root. Constant for
   * the life of the view, so `ctx.open(ctx.homePath)` returns home from any file view.
   */
  readonly homePath: string;
  /**
   * The opened node's file ID: the same for everyone with access to it, and kept through
   * renames and moves. A new file's ID can change once, when it first syncs. `null` only where
   * there is no library, like the public share viewer. Live like `path`; `onPathChange` fires
   * when it changes.
   */
  readonly fileId: string | null;
  /**
   * The widget this view renders, with its embed's argument values checked and converted, or
   * `null` for a home or file view. Fixed for the life of the view: an embed with other values
   * gets a view of its own.
   */
  readonly widget: WidgetInstance | null;
  readonly files: FilesApi;
  readonly multiplayer: MultiplayerApi;
  /**
   * Open a node in the workspace by its path relative to the activation root — the host
   * routes to a file's view (or reveals a folder in the tree) exactly as a click in the
   * library would. Pass `newTab` to open in a new tab instead of replacing the active
   * one. The path may not escape the activation root. Needs no permission.
   */
  open(path: string, newTab?: boolean): Promise<void>;
  /**
   * The web address that opens `path` in this app, for a link or QR code to give someone; `""`
   * is the home view. `null` while the app has no address of its own, because it isn't
   * shared, or when the path leaves the app folder. Fixed for the life of the view.
   */
  linkTo(path: string): string | null;
  /**
   * Name the page the view shows, for its tab in Lightfern and the browser tab on the app's
   * address. A page you haven't named shows the route's or app's name, as does `null`, so call it
   * on every page; `useTitle` in React does that for you.
   */
  setTitle(title: string | null): void;
  /**
   * Call `listener` with the new `path` when the user opens another node that routes to
   * this view — including one matched by a different contribution, as long as it is the
   * same entry module in the same activation folder. The view stays mounted and the
   * iframe does not reload, so state and in-flight animations survive. Only a different
   * entry module or activation folder replaces the view, and that arrives as a fresh
   * `connect()` rather than here. Also called, with the same path, when `fileId` changes. Returns an unsubscribe.
   */
  onPathChange(listener: (path: string) => void): () => void;
}
