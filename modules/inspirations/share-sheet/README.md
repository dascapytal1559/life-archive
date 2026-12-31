# Inspire: the share sheet's shortcut

An iPhone shortcut that saves what is shared to it to the archive's Inspirations: share a link, some text or a picture, say or type a line about it, done. The words become the item's caption, verbatim. docs/features.md's "From the iPhone's share sheet" says what the archive does with it.

## Building it

On a Mac signed in to iCloud, with the address your phone reaches the archive's server at (docs/features.md's example, or your own):

```
./sign.sh https://your-mac.tail1234.ts.net/life-archive/api/inspirations/capture
```

`build-shortcut.py` writes the shortcut unsigned, and `sign.sh` signs it with macOS's `shortcuts sign --mode anyone`, so any phone can install it, into `Inspire.shortcut` in this folder. Both files hold that address, so git ignores them. For another address, build it again, or edit the **Get Contents of URL** action's URL in Shortcuts.

## Installing it (once, about a minute)

The phone needs Tailscale connected and the Shortcuts app.

1. Get `Inspire.shortcut` onto the phone: AirDrop it from the Mac, or put it in iCloud Drive.
2. Tap the file. Shortcuts opens it and shows its actions; tap **Add Shortcut**.
3. Share something to it. The first time it reaches the archive, iOS asks whether Inspire may send to that address: **Always Allow**.
4. In any app, **Share**, then **Inspire** among the actions (**Edit Actions…** at the bottom of the share sheet once, to add it to Favourites, puts it at the top).

## Using it

- Share, **Inspire**, and the box *Your words about it (speak or type)* appears: the keyboard's microphone dictates, or type, then **Done**.
- A notification says **Saved #42 (new): …**, or *Saved #42 again (kept before)* for one already saved, whose new words are added after the old ones.
- Anything wrong shows an alert, **Not saved**, with the archive's reason. With no tailnet or the server down the shortcut stops with its own error, never silently.
- A share with no words still saves the thing; its words can be added later on the Inspirations page.

## What it sends

A form posted to the address: `link` (the URLs in what was shared), `text` (what was shared, as text), `caption` (the words), `origin` (`share-sheet`) and `file` (a shared picture).
