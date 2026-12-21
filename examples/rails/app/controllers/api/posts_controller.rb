module Api
  class PostsController < ApplicationController
    def index
      render json: [{ id: 1, user_id: params[:user_id].to_i, title: "Hello" }]
    end
  end
end
