require "rails"
require "action_controller/railtie"

class DemoApp < Rails::Application
  config.root = __dir__
  config.eager_load = false
  config.api_only = true
  config.secret_key_base = "demo-only"
  config.hosts.clear
  config.logger = Logger.new(nil)
end

DemoApp.initialize!
run DemoApp
