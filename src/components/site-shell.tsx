import { AccountMenu } from "./account-menu";
import Image from "next/image";
import Link from "next/link";
import { Icon } from "@/components/ui/icon";
import tripMateLogo from "../../public/images/logo/tripmate_logo_blue_transparent.png";
export function Brand() {
  return (
    <Link href="/" className="brand" aria-label="TripMate — Trang chủ">
      <Image
        src={tripMateLogo}
        alt="TripMate"
        sizes="(max-width: 640px) 130px, 180px"
        preload
        className="brand-logo"
      />
    </Link>
  );
}
export function SiteHeader() {
  return (
    <header className="site-header">
      <a href="#main-content" className="skip-link">
        Đến nội dung chính
      </a>
      <div className="container header-top">
        <Brand />
        <div className="header-utilities">
          <span className="locale">
            <Icon name="language" size={18} aria-hidden="true" /> Tiếng Việt{" "}
            <span className="currency">VND</span>
          </span>

          <AccountMenu />
        </div>
      </div>
    </header>
  );
}
export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="container footer-main">
        <div className="footer-brand">
          <Brand />
          <p>
            Mỗi chuyến đi bắt đầu từ một lựa chọn.
            <br />
            Tìm cảm hứng, khám phá và đi cùng TripMate.
          </p>
        </div>
        <div>
          <h2>Khám phá</h2>
          <Link href="/?service=hotels&submitted=1#catalog">Khách sạn</Link>
          <Link href="/?service=restaurants&submitted=1#catalog">Nhà hàng</Link>
          <Link href="/?service=attractions&submitted=1#catalog">
            Điểm tham quan
          </Link>
        </div>
        <div>
          <h2>Cùng TripMate</h2>
          <Link href="/#planner">Trợ lý AI Lịch trình</Link>
          <a href="#destinations">Điểm đến Việt Nam</a>
          <a href="#help">Hướng dẫn khám phá</a>
          <a href="#search">Tìm địa điểm</a>
        </div>
        <div className="footer-locale">
          <h2>Dành cho hành trình của bạn</h2>
          <span>
            <Icon name="language" size={18} aria-hidden="true" /> Tiếng Việt ·
            VND
          </span>
          <p>
            Thông tin đặt chỗ được xác nhận
            <br />
            riêng theo từng dịch vụ.
          </p>
        </div>
      </div>
      <div className="container footer-bottom">
        <span>© TripMate. Khám phá theo cách của bạn.</span>
        <a href="/images/travel/CREDITS.txt" target="_blank" rel="noreferrer">
          Nguồn ảnh điểm đến <span className="sr-only">(mở tab mới)</span>
        </a>
      </div>
    </footer>
  );
}
