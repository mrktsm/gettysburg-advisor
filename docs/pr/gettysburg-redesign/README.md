# Gettysburg advisor UI preview

Screenshots show the final UI at commit `d630cba8f10516c777333041ec5b7529d7175f5b`:

- `desktop.jpg`: welcome screen at 1280 × 900.
- `mobile.jpg`: welcome screen at 375 × 625, with the greeting and subtitle each on one line. The viewport deliberately cuts through the photo so its bottom corners and carousel controls are outside the screenshot.
- `chat-desktop.jpg`: conversation at 1280 × 900.
- `chat-mobile.jpg`: conversation at 375 × 812.

Chat previews use canned replies from the existing mock client to demonstrate markdown and typography. Course seats in these screenshots are sample data.

The screenshots contain only the final design. To restore Avant Garde, Mrs Eaves, and the prior typography while keeping the campus carousel/photo changes, revert the isolated typography commit:

```sh
git revert d630cba8f10516c777333041ec5b7529d7175f5b
```

## Welcome screen

| Desktop | Mobile |
| --- | --- |
| ![Desktop welcome screen](desktop.jpg) | ![Mobile welcome screen](mobile.jpg) |

## Conversation

| Desktop | Mobile |
| --- | --- |
| ![Desktop conversation](chat-desktop.jpg) | ![Mobile conversation](chat-mobile.jpg) |
