import UIKit

/// A screen with one of most things `ViewHierarchyRecorder` describes, and the changes an app would make to it.
@MainActor
final class ViewHierarchySampleScreen {
    let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 390, height: 700))
    let content = UIView()
    let titleLabel = UILabel()
    let secretLabel = UILabel()
    let nameField = UITextField()
    let passwordField = UITextField()
    let list = UIScrollView()
    private let popup = UIView()

    init() {
        window.overrideUserInterfaceStyle = .light
        content.frame = window.bounds
        content.backgroundColor = .systemGroupedBackground
        window.addSubview(content)

        titleLabel.frame = CGRect(x: 20, y: 24, width: 350, height: 40)
        titleLabel.font = .systemFont(ofSize: 30, weight: .bold)
        titleLabel.text = "Orders"
        content.addSubview(titleLabel)

        let paragraph = UILabel(frame: CGRect(x: 20, y: 68, width: 350, height: 62))
        paragraph.numberOfLines = 3
        paragraph.font = .systemFont(ofSize: 15)
        paragraph.textColor = .secondaryLabel
        paragraph.text = "This text is long enough to wrap onto several lines, and the player has to break them exactly where "
            + "the phone did, then cut the last one short."
        content.addSubview(paragraph)

        addCard()
        addControls()
        addList()

        window.makeKeyAndVisible()
        settle()
    }

    /// Lays out and lets the presentation layers catch up.
    func settle() {
        window.layoutIfNeeded()
        CATransaction.flush()
    }

    private func addCard() {
        let card = UIView(frame: CGRect(x: 20, y: 146, width: 350, height: 96))
        card.backgroundColor = .white
        card.layer.cornerRadius = 14
        card.layer.shadowOpacity = 0.2
        card.layer.shadowRadius = 6
        card.layer.shadowOffset = CGSize(width: 0, height: 3)
        card.layer.borderWidth = 1
        card.layer.borderColor = UIColor.systemGray4.cgColor
        content.addSubview(card)

        let photo = UIImageView(frame: CGRect(x: 12, y: 12, width: 72, height: 72))
        photo.image = UIGraphicsImageRenderer(size: CGSize(width: 144, height: 144)).image { context in
            UIColor.systemIndigo.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 144, height: 144))
            UIColor.systemYellow.setFill()
            context.cgContext.fillEllipse(in: CGRect(x: 30, y: 30, width: 84, height: 84))
        }
        photo.layer.cornerRadius = 10
        photo.clipsToBounds = true
        card.addSubview(photo)

        let rich = NSMutableAttributedString(string: "Bold, ", attributes: [.font: UIFont.boldSystemFont(ofSize: 17)])
        rich.append(NSAttributedString(string: "red", attributes: [.font: UIFont.systemFont(ofSize: 17),
                                                                    .foregroundColor: UIColor.systemRed,
                                                                    .underlineStyle: NSUnderlineStyle.single.rawValue]))
        rich.append(NSAttributedString(string: " & Menlo", attributes: [.font: UIFont(name: "Menlo", size: 15) as Any]))
        let richLabel = UILabel(frame: CGRect(x: 96, y: 14, width: 240, height: 24))
        richLabel.attributedText = rich
        card.addSubview(richLabel)

        secretLabel.frame = CGRect(x: 96, y: 48, width: 180, height: 24)
        secretLabel.text = "account-4242"
        card.addSubview(secretLabel)

        let star = UIImageView(frame: CGRect(x: 304, y: 44, width: 30, height: 30))
        star.image = UIImage(systemName: "star.fill")
        star.tintColor = .systemOrange
        star.contentMode = .scaleAspectFit
        card.addSubview(star)
    }

    private func addControls() {
        nameField.frame = CGRect(x: 20, y: 258, width: 168, height: 36)
        nameField.borderStyle = .roundedRect
        nameField.text = "Ada Lovelace"
        content.addSubview(nameField)

        passwordField.frame = CGRect(x: 202, y: 258, width: 168, height: 36)
        passwordField.borderStyle = .roundedRect
        passwordField.isSecureTextEntry = true
        passwordField.text = "hunter2"
        content.addSubview(passwordField)

#if os(iOS)
        let toggle = UISwitch(frame: CGRect(x: 20, y: 308, width: 51, height: 31))
        toggle.isOn = true
        content.addSubview(toggle)
        let slider = UISlider(frame: CGRect(x: 90, y: 308, width: 180, height: 31))
        slider.value = 0.4
        content.addSubview(slider)
#endif
        let progress = UIProgressView(frame: CGRect(x: 290, y: 321, width: 80, height: 4))
        progress.progress = 0.6
        content.addSubview(progress)

        let banner = UIView(frame: CGRect(x: 20, y: 352, width: 260, height: 40))
        let gradient = CAGradientLayer()
        gradient.frame = banner.bounds
        gradient.colors = [UIColor.systemPink.cgColor, UIColor.systemBlue.cgColor]
        gradient.startPoint = CGPoint(x: 0, y: 0.5)
        gradient.endPoint = CGPoint(x: 1, y: 0.5)
        banner.layer.addSublayer(gradient)
        content.addSubview(banner)

        let shape = CAShapeLayer()
        shape.path = UIBezierPath(arcCenter: CGPoint(x: 310, y: 372), radius: 17, startAngle: 0, endAngle: 4.4, clockwise: true).cgPath
        shape.fillColor = nil
        shape.strokeColor = UIColor.systemGreen.cgColor
        shape.lineWidth = 5
        content.layer.addSublayer(shape)

        let tilted = UIView(frame: CGRect(x: 338, y: 356, width: 30, height: 30))
        tilted.backgroundColor = .systemTeal
        tilted.transform = CGAffineTransform(rotationAngle: .pi / 6)
        content.addSubview(tilted)
    }

    private func addList() {
        list.frame = CGRect(x: 0, y: 408, width: 390, height: 292)
        list.backgroundColor = .white
        list.contentSize = CGSize(width: 390, height: 30 * 52)
        list.showsVerticalScrollIndicator = false
        content.addSubview(list)
        for index in 0..<30 {
            let row = UIView(frame: CGRect(x: 0, y: CGFloat(index) * 52, width: 390, height: 52))
            let label = UILabel(frame: CGRect(x: 20, y: 0, width: 220, height: 51))
            label.text = "Order number \(index + 1)"
            row.addSubview(label)
            let price = UILabel(frame: CGRect(x: 250, y: 0, width: 120, height: 51))
            price.textAlignment = .right
            price.textColor = .systemGray
            price.text = "$\(index * 7 + 3).00"
            row.addSubview(price)
            let line = UIView(frame: CGRect(x: 20, y: 51, width: 370, height: 1))
            line.backgroundColor = .systemGray5
            row.addSubview(line)
            list.addSubview(row)
        }
    }

    /// The changes, in the order to make them.
    var steps: [(name: String, change: () -> Void)] {
        [
            ("scroll", { self.list.contentOffset.y = 20 }),
            ("scroll-far", { self.list.contentOffset.y = 430 }),
            ("text", { self.titleLabel.text = "Orders (3 new)" }),
            ("popup", { self.showPopup() }),
            ("reorder", {
                self.content.bringSubviewToFront(self.titleLabel)
                self.titleLabel.frame.origin.y = 180
                self.nameField.text = ""
                self.nameField.placeholder = "Your name"
            }),
            ("dismiss", {
                self.popup.removeFromSuperview()
                self.titleLabel.frame.origin.y = 24
                self.titleLabel.textColor = .systemPurple
            }),
        ]
    }

    private func showPopup() {
        popup.frame = CGRect(x: 60, y: 220, width: 270, height: 150)
        popup.backgroundColor = .white
        popup.layer.cornerRadius = 20
        popup.layer.shadowOpacity = 0.4
        let label = UILabel(frame: CGRect(x: 20, y: 30, width: 230, height: 24))
        label.textAlignment = .center
        label.font = .systemFont(ofSize: 20, weight: .semibold)
        label.text = "Delete order?"
        popup.addSubview(label)
        let button = UIView(frame: CGRect(x: 60, y: 84, width: 150, height: 44))
        button.backgroundColor = .systemRed
        button.layer.cornerRadius = 22
        let buttonLabel = UILabel(frame: button.bounds)
        buttonLabel.textAlignment = .center
        buttonLabel.textColor = .white
        buttonLabel.text = "Delete"
        button.addSubview(buttonLabel)
        popup.addSubview(button)
        content.addSubview(popup)
    }
}
