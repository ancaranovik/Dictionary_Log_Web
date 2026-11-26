/* DRAFT example sentences for design review. Stored separately from the source glossary.
   status "draft" = written by Claude, NOT yet checked by a logistics expert. Only "reviewed" may ship.
   In the real app: content/examples/en.json + content/examples/vi.json. */
window.EXAMPLES = {
  demurrage: [
    { en: "The containers sat at the terminal for nine days, so we paid four days of demurrage after the five free days ran out.", vi: "Các container nằm ở cảng chín ngày, nên chúng tôi phải trả bốn ngày phí lưu bãi sau khi hết năm ngày miễn phí." },
    { en: "Clear customs quickly to avoid demurrage charges at the port.", vi: "Hãy thông quan nhanh để tránh phí lưu container tại bãi cảng." },
    { en: "The shipping line agreed to extend free time and waive part of the demurrage.", vi: "Hãng tàu đồng ý kéo dài thời gian miễn phí và miễn một phần phí lưu bãi." },
  ],
  detention: [
    { en: "We kept the empty container at our warehouse too long and were charged detention.", vi: "Chúng tôi giữ container rỗng ở kho quá lâu và bị tính phí lưu container (DET)." },
    { en: "Return the empties within seven days, or detention starts to apply.", vi: "Hãy trả vỏ container trong vòng bảy ngày, nếu không sẽ bắt đầu tính phí DET." },
  ],
  consignee: [
    { en: "The consignee named on the bill of lading must present it to collect the cargo.", vi: "Người nhận hàng ghi trên vận đơn phải xuất trình vận đơn để nhận hàng." },
    { en: "Please confirm the consignee's address before we issue the documents.", vi: "Vui lòng xác nhận địa chỉ người nhận hàng trước khi chúng tôi phát hành chứng từ." },
  ],
  consignor: [
    { en: "The consignor booked space on the vessel two weeks before departure.", vi: "Người gửi hàng đã đặt chỗ trên tàu hai tuần trước ngày khởi hành." },
    { en: "As the consignor, the factory is responsible for packing the goods correctly.", vi: "Với tư cách người gửi hàng, nhà máy chịu trách nhiệm đóng gói hàng đúng cách." },
  ],
  backhaul: [
    { en: "After delivering to Hai Phong, the truck picked up a backhaul load to Hanoi.", vi: "Sau khi giao hàng ở Hải Phòng, xe tải nhận thêm một chuyến hàng chiều về Hà Nội." },
    { en: "Finding backhauls cuts empty miles and lowers our transport cost.", vi: "Tìm được hàng chiều về giúp giảm quãng đường chạy rỗng và hạ chi phí vận tải." },
  ],
  jetsam: [
    { en: "During the storm, the crew threw some drums overboard, and the jetsam later washed up on the beach.", vi: "Trong cơn bão, thủy thủ đoàn vứt một số thùng phuy xuống biển, và số hàng đó sau đó dạt vào bờ." },
    { en: "Unlike flotsam, jetsam is cargo thrown overboard on purpose.", vi: "Khác với hàng trôi nổi sau tai nạn, jetsam là hàng bị chủ động vứt xuống biển." },
  ],
  tare: [
    { en: "A standard 20-foot container has a tare weight of about 2,200 kg.", vi: "Một container 20 feet tiêu chuẩn có trọng lượng vỏ khoảng 2.200 kg." },
    { en: "Subtract the tare from the gross weight to find the weight of the cargo.", vi: "Lấy tổng trọng lượng trừ đi trọng lượng bì để ra trọng lượng hàng." },
  ],
  pallet: [
    { en: "Each pallet holds forty cartons, stacked and shrink-wrapped.", vi: "Mỗi pallet chứa bốn mươi thùng carton, được xếp chồng và quấn màng co." },
    { en: "The forklift moved the pallets from the dock to the racking.", vi: "Xe nâng chuyển các pallet từ cửa nhập hàng lên hệ thống kệ." },
  ],
  berth: [
    { en: "The vessel is waiting at anchor because no berth is free until tomorrow.", vi: "Tàu đang neo chờ vì đến ngày mai mới có cầu tàu trống." },
    { en: "Loading starts as soon as the ship is alongside the berth.", vi: "Việc xếp hàng bắt đầu ngay khi tàu cập cầu." },
  ],
};
window.EXAMPLES_META = { status: "draft", author: "Claude", reviewed_by: null };
