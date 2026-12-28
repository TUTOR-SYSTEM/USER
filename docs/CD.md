# Deploy lên VPS khi có commit trên `develop` (user)

- `ci.yaml`: push lên nhánh khác `develop` thì chạy typecheck, lint, test, build.
- `cd.yaml` (`Deploy`): push lên `develop` thì build image, push `<dockerhub-username>/tutor-user` với tag version và `latest`, gắn git tag `vX.Y.Z`, rồi SSH vào VPS chạy `scripts/deploy.sh`.

## Chuẩn bị (làm một lần)

### VPS

1. Có Docker Engine, Compose plugin và user deploy thuộc nhóm `docker`.
2. Hạ tầng postgres/redis/rabbitmq (repo gateway) đang chạy, mạng `tutor-app` đã tồn tại.
3. Tạo `~/tutor/docker.env` chứa biến môi trường của service (nguồn duy nhất). Lần deploy đầu, `scripts/deploy.sh` chép file này sang `~/tutor/user/docker.env` một lần; sau đó file trong `~/tutor/user` được giữ nguyên và không bị ghi đè. Muốn đổi biến thì sửa trực tiếp file đó trên VPS. Workflow chỉ chép `docker-compose.yml`, `scripts/deploy.sh` và `scripts/check-env.mjs`.
4. Repo Docker Hub riêng tư: chạy `docker login` bằng user deploy với token chỉ đọc.

### GitHub (Settings → Secrets and variables → Actions)

| Loại | Tên | Giá trị |
|---|---|---|
| Variable | `DOCKERHUB_USERNAME` | Tên tài khoản Docker Hub |
| Secret | `DOCKERHUB_TOKEN` | Access token, quyền Read & Write |
| Secret | `VPS_HOST`, `VPS_USER` | Địa chỉ và user deploy |
| Secret | `VPS_PORT` | Cổng SSH, không khai thì dùng 22 |
| Secret | `VPS_SSH_KEY` | Private key SSH của user deploy |
| Secret | `VPS_KNOWN_HOSTS` | Kết quả `ssh-keyscan -p <cổng> <host>` |

## Migration database

`Deploy` **không** chạy migration. Schema của database dùng chung do `gateway`/`tutor` tạo và migrate;
đổi schema thì làm ở đó trước khi merge vào `develop`.

Không chạy `bun run db:migrate` trên database đã có bảng `users`: migration `init_user` tạo lại
`user_role` và `users` nên sẽ lỗi "already exists" và để lại bản ghi migration thất bại trong
`_prisma_migrations` (bảng dùng chung với `tutor`). Lệnh đó chỉ dành cho database trống.

## Version

`scripts/next-version.sh`: chưa có tag thì `1.0.0`, sau đó tăng dần (`1.0.9` → `1.1.0`). Chạy lại `Deploy` cho commit đã có tag thì giữ nguyên version.

## Rollback

```bash
cd ~/tutor/user
SERVICE_IMAGE=<dockerhub-username>/tutor-user:<version-cũ> bash scripts/deploy.sh
```

## Xem phiên bản đang chạy

```bash
docker compose --env-file docker.env exec -T user printenv APP_VERSION GIT_COMMIT
```
