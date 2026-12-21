FROM python:3.13-slim-bookworm@sha256:e7eb637a371cde6969075753238611dfda78dc9eeea4b5790708ebf4f1addee7
LABEL org.opencontainers.image.title="Eidolarium" \
      org.opencontainers.image.description="Browser studio for audio-reactive visuals, live cue lists and projection mapping" \
      org.opencontainers.image.source="https://github.com/cephyrixzyth/Eidolarium" \
      org.opencontainers.image.licenses="MIT"
WORKDIR /opt/eidolarium
COPY --chown=0:0 . .
# Built-in HTTPS keeps its self-signed certificates here. Map it to a host
# folder (appdata on Unraid) so devices that trust the certificate keep trusting it.
RUN mkdir -p /config && chown 10001:10001 /config
# EIDOLARIUM_DATA, or the old PRISM_DATA, still picks another folder.
ENV EIDOLARIUM_DATA_DEFAULT=/config
USER 10001:10001
EXPOSE 4863/tcp
HEALTHCHECK --interval=30s --timeout=4s --start-period=10s \
  CMD ["python", "-c", "import http.client as h; c=h.HTTPConnection('127.0.0.1', 4863, timeout=3); c.request('GET', '/'); assert c.getresponse().status < 400"]
CMD ["python", "-B", "-u", "launch.py", "--web-only", "--host", "0.0.0.0", "--no-browser"]
