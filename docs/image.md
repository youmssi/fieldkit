# The image

For a bank, [docs/deployment.md](deployment.md) shows the two network layouts: a public
portal, and the internal network only, where agents alone fill forms.

`ghcr.io/youmssi/fieldkit` holds `fieldkit-server` and the page it serves; it listens on port
8070 and runs as a user without privileges. `edge` follows `develop`; a release publishes
`X.Y.Z`, `X.Y` and `latest`. Each image has an SBOM and a provenance attestation, has no fixable
high or critical finding when it is published, and a release is signed with cosign:

```bash
cosign verify --key cosign.pub --insecure-ignore-tlog ghcr.io/youmssi/fieldkit:X.Y.Z
docker run -p 8070:8070 -v "$PWD/forms:/forms:ro" \
  -e FIELDKIT_FORMS='[{"key":"contact","file":"/forms/contact.json"}]' ghcr.io/youmssi/fieldkit:X.Y.Z
```

Every setting is an environment variable ([Settings](server.md#settings)); the image sets only
`FIELDKIT_LISTEN=0.0.0.0:8070`.

The image also carries a demonstration form, [`examples/demo.json`](../examples/demo.json): a salary
loan pre-qualification in English and French, with fictional answers and no personal data. It
starts Fieldkit on its own, with no database, Runtime or mail service, for instance on a free
hosting plan:

```bash
docker run -p 8070:8070 \
  -e FIELDKIT_FORMS='[{"key":"demo","file":"/app/examples/demo.json"}]' ghcr.io/youmssi/fieldkit:X.Y.Z
```

Answers to it are checked and given a reference, then dropped: no webhook, store or Runtime
receives them. Point `FIELDKIT_FORMS` at a release in Donka later, without changing the image.
