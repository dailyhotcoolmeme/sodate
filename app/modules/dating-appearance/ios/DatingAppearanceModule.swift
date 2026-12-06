import ExpoModulesCore

public class DatingAppearanceModule: Module {
  public func definition() -> ModuleDefinition {
    Name("DatingAppearance")
    Function("saveTheme") { (theme: String) in
      guard theme == "dark" || theme == "light" else { return }
      UserDefaults.standard.set(theme, forKey: "sodateAppearance")
    }
  }
}
