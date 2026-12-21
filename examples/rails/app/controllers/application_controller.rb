class ApplicationController < ActionController::API
  rescue_from(User::NotFound) { render json: { error: "not found" }, status: :not_found }
end
