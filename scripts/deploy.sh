#!/usr/bin/env bash
# Kéo image từ Docker Hub và chạy lại service `user` trên VPS.
#
# Dùng (trên VPS):  SERVICE_IMAGE=<user>/<image>:<version> bash scripts/deploy.sh
# Cần sẵn: file docker.env trong thư mục này, hạ tầng (postgres/redis/rabbitmq) đang chạy trên mạng tutor-app.
# Repo Docker Hub riêng tư thì cần `docker login` trước.
# KHÔNG chạy migration database: xem docs/CD.md.

set -Eeuo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

SERVICE="user"
PORT="4001"
STEP="khởi động"

# CI_LOG=1 (do cd.yaml đặt): in theo dạng GitHub Actions để lỗi hiện ở Annotations
report() {
  if [[ -n "${CI_LOG:-}" ]]; then
    echo "::error title=Lỗi deploy trên VPS::$*"
  else
    echo "[LỖI] $*" >&2
  fi
}

die() {
  report "Bước '$STEP': $*"
  exit 1
}

log() {
  STEP="$1"
  echo "[$(date '+%H:%M:%S')] $STEP"
}

trap 'rc=$?; report "Bước \"$STEP\" thất bại (exit $rc): $BASH_COMMAND"' ERR

compose() {
  docker compose --env-file docker.env "$@"
}

log "Kiểm tra môi trường"
[[ -n "${SERVICE_IMAGE:-}" ]] || die "Chưa đặt SERVICE_IMAGE (vd user/image:1.0.0)."
export SERVICE_IMAGE
command -v docker >/dev/null || die "Chưa cài docker."
docker compose version >/dev/null 2>&1 || die "Chưa cài docker compose plugin."
docker info >/dev/null 2>&1 || die "Không gọi được Docker (daemon tắt hoặc user chưa thuộc nhóm docker)."
[[ -f docker.env ]] || die "Thiếu $PWD/docker.env, tạo file này trên VPS trước."
docker network inspect tutor-app >/dev/null 2>&1 || die "Chưa có mạng tutor-app, chạy hạ tầng trước."

log "Kéo image $SERVICE_IMAGE (lỗi quyền thì chạy docker login)"
compose pull "$SERVICE"

log "Chạy container mới"
compose up -d --no-build "$SERVICE"

log "Health check cổng $PORT trong container"
# Có phản hồi HTTP (khác 5xx) là service đã lắng nghe
check="fetch('http://127.0.0.1:$PORT/').then(r => process.exit(r.status < 500 ? 0 : 1), () => process.exit(1))"
healthy=0
for _ in $(seq 1 30); do
  if compose exec -T "$SERVICE" node -e "$check" >/dev/null 2>&1; then
    healthy=1
    break
  fi
  sleep 2
done
if [[ "$healthy" != 1 ]]; then
  compose logs --tail 50 "$SERVICE" || true
  die "Service không trả lời, xem log container ở trên."
fi

log "Phiên bản đang chạy"
# Image cũ (rollback) không có APP_VERSION: không coi là lỗi
compose exec -T "$SERVICE" printenv APP_VERSION GIT_COMMIT || true

echo "[OK] Deploy xong."
