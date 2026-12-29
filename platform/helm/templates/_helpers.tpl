{{/*
Image reference with optional digest pinning.
Usage: include "virgo.imageRef" (dict "image" .Values.image "digest" .Values.imageDigest)
When digest is set it must be a sha256 digest (sha256:<64 hex>); any tag
or digest already present on image is stripped and replaced, so
image=repo:tag + imageDigest=sha256:... renders repo@sha256:...
No digest is ever invented here: the operator supplies the digest of an
image they built or pulled and verified (docker buildx imagetools
inspect <image> or the registry UI), and updates it deliberately.
*/}}
{{- define "virgo.imageRef" -}}
{{- $image := .image -}}
{{- if .digest -}}
{{- if not (regexMatch "^sha256:[0-9a-f]{64}$" .digest) -}}
{{- fail (printf "image digest %q is not sha256:<64 lowercase hex>" .digest) -}}
{{- end -}}
{{- $repo := regexReplaceAll "@.*$" $image "" -}}
{{- $repo = regexReplaceAll ":[^/:]+$" $repo "" -}}
{{- printf "%s@%s" $repo .digest -}}
{{- else -}}
{{- $image -}}
{{- end -}}
{{- end -}}
