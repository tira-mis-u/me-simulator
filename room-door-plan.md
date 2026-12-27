# Cửa mở sang phòng bên cạnh

## Mục tiêu

Từ phòng học hiện tại, người chơi mở một cánh cửa hữu hình, tự đi qua ngưỡng vào phòng kế bên rồi quay lại. PC, điện thoại và nội thất vẫn thuộc cùng phiên mô phỏng.

## Chuẩn bị

- Chốt phòng đầu tiên ở phía tây. Điểm thử là tường trái tại `x = -3.2`, quanh `z = -0.05`. Đo lối đi trong cảnh thật trước khi dựng khung vì có tranh gần vị trí này và cây ở phía trước. Tạm dựng phòng kế bên rộng khoảng 4 m, sâu 3 m để đo đường đi trước khi bố trí nội thất.
- Dự kiến lỗ cửa rộng khoảng 1.05 m và cao 2.1 m. Chừa khoảng trống ở cả hai phía cho bán kính người chơi 0.24 m và quỹ đạo cánh cửa. Ưu tiên cho cánh mở về phía phòng mới để dễ bố trí lối đi ở phòng học.

## Thứ tự làm

1. **Dựng hai phòng liền nhau.** Trong [room.js](src/objects/room.js), chia đoạn tường trái thành hai mép tường và phần trên khung cửa. Dựng riêng phần sàn, tường và trần của phòng mới trong cùng scene, dùng hệ tọa độ chung, chung mặt sàn và một bộ đèn môi trường. Kiểm tra bằng mắt từ hai phía rằng khung khít với tường, ngưỡng phẳng và nội thất hiện tại chừa lối tiếp cận.
2. **Cho người chơi bước qua đúng lỗ cửa.** Trong [app.js](src/app.js), thay phần kẹp vị trí vào một hình chữ nhật trong `collide()` bằng collider theo đoạn tường thực tế của cả hai phòng. Giữ cơ chế đẩy khỏi hộp va chạm hiện có. Dùng vùng bước hợp lệ của hai phòng làm lớp chặn rơi ra ngoài nhà, với vị trí hợp lệ cuối cùng để cứu người chơi khi lọt biên. Kiểm tra đi chéo vào mép khung, nhảy sát tường, chạy qua ngưỡng và quay lại bằng cùng bộ điều khiển.
3. **Lắp cánh và bản lề.** Dùng một group xoay quanh mép bản lề, tách collider cánh khỏi collider tường. Đăng ký cánh vào danh sách vật thể động trước bước đóng băng ma trận trong `app.js`. Thêm trạng thái mở/đóng trong [state.js](src/core/state.js). Cửa chặn lối cho tới khi đủ mở và không bắt đầu đóng nếu người chơi đang chiếm ngưỡng. Kiểm tra spam đóng/mở, đứng giữa cửa và đi qua khi animation vừa kết thúc.
4. **Nối tương tác với điều khiển sẵn có.** Đăng ký cửa qua [helpers.js](src/objects/helpers.js) và xử lý qua `handleClick`. Cho phép bấm hoặc chạm để mở. Chặn tương tác xuyên cánh/tường giữa hai phòng tại đường raycast của lối mới. Kiểm tra rằng tay nắm phía bên kia dùng được, còn đồ vật khuất sau cửa đóng không nhận thao tác.
5. **Kiểm tra trạng thái khi đi và quay lại.** Bản đầu giữ điểm xuất phát hiện tại khi tải trang, khôi phục trạng thái cửa đã lưu bằng giá trị mặc định tương thích save cũ. Thử rời PC với bản nháp đang mở, bước sang phòng mới, quay lại và mở màn hình. Kiểm tra thêm Reset phòng, ngắt điện PC và reload khi cửa đang mở.
6. **Chốt nghiệm thu trước khi thêm phòng thứ ba.** Chạy liên tục ít nhất 10 lượt qua lại bằng bàn phím và một lượt bằng cảm ứng. Xác nhận không có điểm kẹt, không xuyên tường, bản nháp PC còn đúng nội dung và số collider không tăng qua mỗi lần mở cửa. So sánh độ mượt với cảnh một phòng trên cùng thiết bị.

## Quyết định triển khai

Giữ hai phòng trong một scene ở bản đầu để nhìn thấy phòng kế bên khi cửa mở và đi liên tục qua ngưỡng. Cách này giữ hệ thống camera, tương tác và phiên PC hiện có. Khi thêm nhiều phòng và đo thấy chi phí render tăng rõ, có thể nhóm mesh theo phòng để ẩn phần không nhìn thấy. Việc tải cảnh riêng chỉ cần xem xét khi nhóm hiển thị không còn đủ.
