import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import {
  ArrowUpRight,
  Compass,
  MapPin,
  Search,
  SlidersHorizontal,
} from "lucide-react";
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
    note: "Một hẹn với biển",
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
          <h1 id="hero-title">Đi gần. Trải nghiệm xa.</h1>
          <p>
            Tìm nơi nghỉ, quán ngon và điểm khám phá
            <br className="desktop-break" /> cho chuyến đi Việt Nam của bạn.
          </p>
          <span className="hero-location">
            <MapPin size={16} aria-hidden="true" /> Vịnh Hạ Long, Quảng Ninh
          </span>
        </div>
      </section>
      <Suspense
        fallback={
          <div className="container search-loading" role="status">
            Đang chuẩn bị tìm kiếm…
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
                <Compass size={18} aria-hidden="true" /> Khám phá theo điểm đến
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
                  <ArrowUpRight
                    aria-hidden="true"
                    className="destination-arrow"
                    size={24}
                  />
                </Link>
              ))}
            </div>
          </section>
        </Catalog>
      </Suspense>
      <section
        className="how-strip container"
        aria-label="Khám phá cùng TripMate"
      >
        <div>
          <Search aria-hidden="true" />
          <p>
            <strong>Bắt đầu từ điểm đến</strong>
            <span>Tìm theo khu vực hoặc tên địa điểm.</span>
          </p>
        </div>
        <div>
          <SlidersHorizontal aria-hidden="true" />
          <p>
            <strong>Chọn theo cách của bạn</strong>
            <span>Nơi nghỉ, ẩm thực và điểm tham quan.</span>
          </p>
        </div>
        <div>
          <Compass aria-hidden="true" />
          <p>
            <strong>Hiểu rõ trước khi đi</strong>
            <span>Xem thông tin và đối chiếu nguồn cung cấp.</span>
          </p>
        </div>
      </section>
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
              Không. Danh mục cung cấp thông tin địa điểm, chưa xác nhận phòng,
              bàn hoặc vé còn trống. Giá và tình trạng còn chỗ cần được kiểm tra
              theo ngày trước khi đặt.
            </p>
          </details>
          <details>
            <summary>Tôi đã có thể đặt dịch vụ trên trang này chưa?</summary>
            <p>
              Trang này hiện hỗ trợ khám phá danh mục. Giao diện đặt dịch vụ và
              quản lý chuyến đi sẽ được bổ sung sau. Bạn chưa thực hiện giao
              dịch hay thanh toán khi tìm kiếm tại đây.
            </p>
          </details>
        </div>
      </section>
    </main>
  );
}
