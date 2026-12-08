# Storybook images

Drop image files here and reference them by filename from a scenario's
`story` legs (see `../README.md`). Nothing needs to exist here yet -- any
leg whose `image` is missing, or whose file 404s, just falls back to a
placeholder automatically. Empty on purpose for now: real art (planned as
ChatGPT-rendered storybook illustrations) hasn't been made yet.

No size/format requirements enforced in code, but a consistent aspect ratio
across a scenario's legs will look best -- the display area is roughly
4:3 (see `#storybook-image-wrap` in `../../css/style.css` if you want to
change that).
