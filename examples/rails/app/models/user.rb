class User
  class NotFound < StandardError; end
  ALL = { 1 => { id: 1, name: "Ada" }, 2 => { id: 2, name: "Linus" } }.freeze

  def self.all = ALL.values
  def self.find(id) = ALL.fetch(id.to_i) { raise NotFound }
end
