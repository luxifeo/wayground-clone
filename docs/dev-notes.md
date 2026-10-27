# Ghi chú phát triển và vận hành

Ghi lại những thứ đáng chú ý gặp trong quá trình phát triển và vận hành: sự cố, nguyên nhân, cách kiểm tra, cách xử lý, và những điều dễ hiểu sai. Mục mới nhất ở trên cùng.

Repo public: không ghi URL public, hostname, IP hay thông tin máy. Dùng chỗ giữ chỗ như `<public-host>`, `<relay-ip>`.

Mẫu một mục:

```markdown
## YYYY-MM-DD: <tóm tắt ngắn>

- **Triệu chứng:** …
- **Nguyên nhân:** … (ghi rõ phần nào đã xác nhận, phần nào là suy đoán)
- **Cách kiểm tra:** lệnh và kết quả mong đợi
- **Cách xử lý:** …
- **Bài học / đã đổi gì:** …
```

---

## 2026-10-27: Máy ngoài không vào được URL public, nhưng `app:status` báo `ok`

- **Triệu chứng:**
  - Người dùng bên ngoài không mở được URL public.
  - Trên máy chạy app, `npm run app:status` vẫn báo DB, app, Funnel đều chạy và `Public: ok`.
  - `tailscale funnel status` và `tailscale serve status --json` đều đúng: `AllowFunnel: true`, `/` → `http://127.0.0.1:4000`. Node có capability `funnel`.
- **Vì sao `app:status` báo `ok` sai:**
  - Trên chính máy chạy app, MagicDNS của Tailscale trả hostname `*.ts.net` về **IP tailnet** (`100.x.x.x`). Điều này xảy ra cả khi chỉ định DNS server khác (`Resolve-DnsName -Server 8.8.8.8`), vì Tailscale chặn truy vấn DNS cổng 53 trên máy.
  - Vì vậy, khi kiểm tra từ máy này, request đi thẳng vào node qua tailnet, **không đi qua relay Funnel**. Kết quả `ok` chỉ chứng minh app và `tailscale serve` chạy, không chứng minh máy ngoài vào được.
- **Nguyên nhân:**
  - Public DNS trả hostname về 2 IP relay của Funnel.
  - Gửi request qua từng IP relay: TCP kết nối được nhưng TLS handshake thất bại (`curl: (35) schannel: failed to receive handshake`).
  - `tailscale netcheck` cho thấy máy vừa đổi mạng (`portmap: monitor: gateway and self IP changed`).
  - Suy đoán, chưa xác nhận: sau khi máy đổi mạng, kết nối giữa node và relay Funnel không phục hồi hết. Không đọc được log của `tailscaled` (thư mục `ProgramData`, cần quyền admin) để xác nhận.
- **Cách kiểm tra đường public thật từ máy chạy app** (Git Bash). Lấy IP relay qua DNS-over-HTTPS để Tailscale không chặn được, rồi ép `curl` đi qua từng IP:

  ```bash
  HOST=<public-host>   # xem bằng: tailscale funnel status
  for ip in $(curl -s "https://dns.google/resolve?name=$HOST&type=A" | grep -o '"data":"[0-9.]*"' | cut -d'"' -f4); do
    printf "%s: " "$ip"
    curl -sS -o /dev/null -w "%{http_code}\n" --max-time 20 --resolve "$HOST:443:$ip" "https://$HOST/" 2>&1 | tail -1
  done
  ```

  Mọi IP phải trả `200`. Cách chắc nhất vẫn là thử từ một thiết bị không nằm trong tailnet, ví dụ điện thoại tắt Wi-Fi, chỉ dùng 4G.
- **Cách xử lý (theo thứ tự đã làm):**
  1. Bật lại Funnel: `tailscale funnel reset`, rồi `tailscale funnel --bg 4000`. Sau bước này, 1 trong 2 relay trả `200`; relay còn lại vẫn lỗi TLS. Nghĩa là người dùng bên ngoài có thể vào được hoặc không, tuỳ DNS của họ trả IP nào.
  2. Restart dịch vụ Tailscale (PowerShell Administrator): `Restart-Service Tailscale`. Sau bước này, cả 2 relay trả `200` và máy ngoài vào được.

  Cả hai bước đều không restart app ở cổng 4000.
- **Bài học:**
  - Muốn biết đường public có chạy không, phải kiểm tra qua IP relay (lệnh ở trên) hoặc từ thiết bị ngoài tailnet. Không tin vào `Public: ok` của `app:status`.
  - Kiểm tra **tất cả** IP relay. Nếu chỉ một IP lỗi, người dùng sẽ thấy lỗi lúc có lúc không.
  - Sau khi máy đổi mạng (đổi Wi-Fi, VPN, cắm/rút dây mạng), kiểm tra lại đường public.
- **Lần 2, khoảng 21:00 cùng ngày:**
  - Triệu chứng giống lần 1. Lần này `tailscale status` báo node `offline`, kèm cảnh báo "hasn't received a network map from the coordination server". `tailscale netcheck` lại báo `gateway and self IP changed`.
  - Chỉ làm bước 1 (bật lại Funnel). Sau đó `tailscale status` hết báo `offline`, và người dùng mở được URL bằng điện thoại dùng 4G. **Không cần restart dịch vụ.** Lần này không kiểm tra qua từng IP relay.
  - Bước 1 không cần quyền admin nên chạy được khi điều khiển máy từ xa. `Restart-Service Tailscale` thì cần admin: nếu không có ai ngồi ở máy để bấm hộp thoại UAC, lệnh sẽ bị treo.
