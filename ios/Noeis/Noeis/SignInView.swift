import SwiftUI

struct SignInView: View {
    @EnvironmentObject private var session: Session
    @State private var username = ""
    @State private var password = ""
    @State private var creating = false
    @State private var working = false
    @State private var message = ""
    @FocusState private var focus: Field?

    private enum Field { case username, password }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 28) {
                VStack(alignment: .leading, spacing: 10) {
                    HStack(alignment: .bottom) {
                        Text("Noeis").font(.system(size: 52, weight: .medium, design: .serif))
                        Spacer()
                        Harbor()
                    }
                    Text("Everything you read should add up.")
                        .font(.readingLarge)
                        .foregroundStyle(Ink.muted)
                }

                VStack(spacing: 12) {
                    PaperLabeledField("Username") {
                        TextField("", text: $username)
                            .textContentType(.username)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .focused($focus, equals: .username)
                            .submitLabel(.next)
                            .onSubmit { focus = .password }
                    }
                    PaperLabeledField("Password") {
                        SecureField("", text: $password)
                            .textContentType(creating ? .newPassword : .password)
                            .focused($focus, equals: .password)
                            .submitLabel(.go)
                            .onSubmit(submit)
                    }
                }

                if !message.isEmpty {
                    Text(message).font(.footnote).foregroundStyle(Ink.danger)
                }

                Button(action: submit) {
                    HStack {
                        if working { ProgressView().tint(Ink.paper) }
                        Text(creating ? "Create account" : "Sign in").fontWeight(.semibold)
                    }
                    .frame(maxWidth: .infinity, minHeight: 44)
                }
                .buttonStyle(.borderedProminent)
                .disabled(working || username.isEmpty || password.isEmpty)

                Button(creating ? "I already have an account" : "New here? Create an account") {
                    creating.toggle()
                    message = ""
                }
                .font(.subheadline)
                .frame(maxWidth: .infinity)

                if creating {
                    Text("At least 8 characters, with a letter and a number.")
                        .font(.footnote)
                        .foregroundStyle(Ink.subtle)
                        .frame(maxWidth: .infinity)
                }
            }
            .padding(28)
            .frame(maxWidth: 440)
            .frame(maxWidth: .infinity)
            .padding(.top, 32)
        }
        .scrollDismissesKeyboard(.interactively)
        .paper()
        .calmAnimation(.easeOut(duration: 0.2), value: creating)
    }

    private func submit() {
        guard !working, !username.isEmpty, !password.isEmpty else { return }
        working = true
        message = ""
        Task {
            defer { working = false }
            do {
                if creating {
                    try await NoeisAPI.shared.register(username: username, password: password)
                }
                try await session.signIn(username: username, password: password)
            } catch {
                message = error.localizedDescription
            }
        }
    }
}

struct PaperLabeledField<Field: View>: View {
    let title: String
    @ViewBuilder let field: () -> Field

    init(_ title: String, @ViewBuilder field: @escaping () -> Field) {
        self.title = title
        self.field = field
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).font(.subheadline.weight(.medium)).foregroundStyle(Ink.text)
                .accessibilityHidden(true)
            field().textFieldStyle(PaperFieldStyle()).accessibilityLabel(title)
        }
    }
}

struct PaperFieldStyle: TextFieldStyle {
    func _body(configuration: TextField<Self._Label>) -> some View {
        configuration
            .padding(.horizontal, 14)
            .frame(minHeight: 48)
            .background(Ink.paper, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).stroke(Ink.rule))
            .foregroundStyle(Ink.text)
    }
}

/// A small companion to the book illustration on the web.
private struct Harbor: View {
    var body: some View {
        Canvas { context, _ in
            context.fill(Path(ellipseIn: CGRect(x: 64, y: 6, width: 37, height: 37)), with: .color(Color(red: 0.98, green: 0.33, blue: 0.17)))
            func silhouette(_ points: [(CGFloat, CGFloat)], _ ink: Color) {
                var path = Path()
                path.addLines(points.map { CGPoint(x: $0.0, y: $0.1) })
                path.closeSubpath()
                context.fill(path, with: .color(ink))
            }
            silhouette([(17, 53), (48, 4), (46, 52)], Ink.action)
            silhouette([(51, 9), (70, 50), (50, 52)], Ink.text)
            silhouette([(10, 56), (77, 54), (66, 63), (23, 64)], Ink.text)
            for (x, y, width): (CGFloat, CGFloat, CGFloat) in [(73, 47, 36), (82, 52, 34), (78, 59, 17), (0, 67, 116), (22, 72, 54), (82, 71, 18), (47, 77, 21)] {
                silhouette([(x, y), (x + width, y - 1), (x + width / 2, y + 2)], Ink.action)
            }
        }
        .frame(width: 116, height: 80)
        .accessibilityHidden(true)
    }
}
