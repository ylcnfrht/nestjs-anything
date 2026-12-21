module Api
  class UsersController < ApplicationController
    def index
      render json: User.all
    end

    def show
      user = User.find(params[:id])
      render json: user
    end

    def activate
      head :no_content
    end
  end
end
