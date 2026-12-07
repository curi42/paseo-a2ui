# A2UI

Lets agents show interactive UI in the chat using the A2UI v1.0 protocol (basic catalog), instead of only text.

## How it works

The plugin gives every interactive agent an `a2ui_show` tool. The agent sends A2UI messages (`createSurface`, `updateComponents`, `updateDataModel`, `deleteSurface`). The daemon validates them, keeps the current state of each surface, and puts one timeline row per surface in the agent's chat. Updating a surface changes that row in place.

The app draws the 18 basic catalog components with React Native, so surfaces work on desktop, web, iOS and Android: Text, Image, Icon, Video, AudioPlayer, Row, Column, List, Card, Tabs, Modal, Divider, Button, TextField, CheckBox, ChoicePicker, Slider and DateTimeInput.

Inputs write to the surface's local data model. When the user presses a button, the plugin sends the agent a message with the button's `userMessage` followed by an `<a2ui-action>` JSON block (action name, surface, component, resolved context, and the data model when `sendDataModel` is true).

## Limits

- Video and audio open in the browser instead of playing inline.
- Slider is a tap-to-set track with − and + buttons. DateTimeInput is a text field for ISO 8601 values.
- Icons map common names to symbols; unknown names show a dot.
- Text supports bold, italic and inline code. Headings `h1` to `h3` are accepted as an extension.
- Renderer functions other than `formatString`, `@index` and `openUrl` are not evaluated.
- A surface is limited to 60 KiB.

## Data

Surface state is stored on the daemon machine in `~/.paseo/plugin-data/a2ui/surfaces.json` (the 300 most recent surfaces). Nothing is sent outside Paseo.
