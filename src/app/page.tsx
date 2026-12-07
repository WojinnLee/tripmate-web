import { DiscoverySection } from "@/components/discovery-section";
import { PersonalizedSection } from "@/components/personalized-section";
import { TripPlannerWizard } from "@/components/trip-planner-wizard";
import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { Icon } from "@/components/ui/icon";
import { CatLoader } from "@/components/ui/cat-loader";
import { Catalog } from "@/components/catalog";
const destinations = [
  {
    name: "Hạ Long",
    region: "Quảng Ninh",
    note: "Giữa những miền xanh",
    image: "ha-long",
    wide: true,
  },
  {
    name: "Đà Nẵng",
    region: "Đà Nẵng",
    note: "Có hẹn với biển",
    image: "da-nang",
  },
  { name: "Huế", region: "Huế", note: "Chậm lại một chút", image: "hue" },
];
export default function Home() {
  return (
    <main id="main-content">
      <section className="hero" aria-labelledby="hero-title">
        <Image
          src="/images/travel/hero.jpg"
          alt="Núi đá vôi và mặt nước xanh ở vịnh Hạ Long"
          fill
          preload
          sizes="100vw"
          className="hero-image"
        />
        <div className="hero-shade" />
        <div className="container hero-copy">
          <span className="hero-ai-badge">
            <Icon name="ai" size={16} /> TRỢ LÝ AI LỊCH TRÌNH VIỆT NAM
          </span>
          <h1 id="hero-title">Lộ trình thông minh. Hành trình trọn vẹn.</h1>
          <p>
            Để AI lên lịch trình theo ngày, chọn nơi nghỉ, quán ngon và điểm
            <br className="desktop-break" /> khám phá cho chuyến đi Việt Nam của
            bạn.
          </p>
          <div className="hero-actions-row">
            <a href="#planner" className="button primary hero-ai-cta">
              <Icon name="ai" size={18} /> Tạo lịch trình AI ngay
            </a>
            <span className="hero-location">
              <Icon name="place" size={18} aria-hidden="true" /> Vịnh Hạ Long,
              Quảng Ninh
            </span>
          </div>
        </div>
      </section>
      <Suspense
        fallback={
          <div className="container search-loading">
            <CatLoader label="Đang chuẩn bị tìm kiếm…" />
          </div>
        }
      >
        <Catalog>
          <section
            className="discovery"
            id="destinations"
            aria-labelledby="destinations-title"
          >
            <div className="section-heading">
              <div>
                <h2 id="destinations-title">Việt Nam, đi đâu tiếp?</h2>
                <p>Một chút cảm hứng cho hành trình của bạn.</p>
              </div>
              <span className="section-note">
                <Icon name="explore" size={18} aria-hidden="true" /> Khám phá
                theo điểm đến
              </span>
            </div>
            <div className="destination-grid">
              {destinations.map((d) => (
                <Link
                  key={d.name}
                  href={`/?service=hotels&region=${encodeURIComponent(d.region)}#catalog`}
                  className={`destination ${d.wide ? "destination-wide" : ""}`}
                >
                  <Image
                    src={`/images/travel/${d.image}.jpg`}
                    alt={`Phong cảnh ${d.name}`}
                    fill
                    sizes={
                      d.wide
                        ? "(max-width: 640px) 90vw, 50vw"
                        : "(max-width: 640px) 44vw, 25vw"
                    }
                  />
                  <div className="destination-shade" />
                  <div className="destination-copy">
                    <span>{d.note}</span>
                    <h3>{d.name}</h3>
                  </div>
                  <Icon
                    name="external"
                    className="destination-arrow"
                    size={18}
                  />
                </Link>
              ))}
            </div>
          </section>
        </Catalog>
      </Suspense>
      <TripPlannerWizard />
      <PersonalizedSection />
      <DiscoverySection
        service="hotels"
        title="Nơi nghỉ cho hành trình tiếp theo"
      />
      <DiscoverySection
        service="restaurants"
        title="Khám phá ẩm thực địa phương"
      />
      <DiscoverySection
        service="attractions"
        title="Điểm tham quan và trải nghiệm"
      />

      <section
        className="container help-section"
        id="help"
        aria-labelledby="help-title"
      >
        <div>
          <h2 id="help-title">
            Trước khi bạn
            <br /> lên đường
          </h2>
          <p>
            Những điều cần biết khi
            <br /> khám phá cùng TripMate.
          </p>
        </div>
        <div className="faq-list">
          <details>
            <summary>Tôi có thể tìm gì trên TripMate?</summary>
            <p>
              Bạn có thể tìm khách sạn, nhà hàng và điểm tham quan theo tên hoặc
              khu vực. Với khách sạn, bạn có thể lọc thêm theo hạng sao.
            </p>
          </details>
          <details>
            <summary>Kết quả tìm kiếm có nghĩa là còn chỗ không?</summary>
            <p>
              Khi chọn đủ ngày và số lượng, TripMate kiểm tra còn chỗ cho các
              địa điểm đang hiển thị. Kết quả chỉ đúng tại lúc kiểm tra, chưa
              giữ phòng, bàn hoặc vé. Sức chứa phòng theo người lớn và trẻ em
              được kiểm tra từ cấu hình từng loại phòng.
            </p>
          </details>
          <details>
            <summary>Tôi đã có thể đặt dịch vụ trên trang này chưa?</summary>
            <p>
              Mở chi tiết khách sạn, nhà hàng hoặc điểm tham quan để kiểm tra
              còn chỗ, chọn dịch vụ và xác nhận đặt sau khi đăng nhập. Bạn có thể
              xem chi tiết và hủy đơn theo điều kiện trong mục Đơn của tôi.
              Lưu lịch trình riêng không tạo booking hay thanh toán.
            </p>
          </details>
          <details>
            <summary>AI Lịch trình hoạt động và dự toán ngân sách thế nào?</summary>
            <p>
              TripMate AI phân tích mô tả tự nhiên, sở thích và nhịp đi của bạn
              (hỗ trợ Gemini AI và bộ máy tối ưu TripMate AI Engine), chọn 100%
              địa điểm có thật trong cơ sở dữ liệu và sắp xếp theo tọa độ gần
              nhau. Chi phí được tính từ giá vé hoặc mức trung bình cấu hình sẵn;
              các mục chưa có giá được đánh dấu rõ để bạn tự bổ sung.
            </p>
          </details>
        </div>
      </section>
    </main>
  );
}
