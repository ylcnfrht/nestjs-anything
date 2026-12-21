Rails.application.routes.draw do
  get "/health", to: "health#show"

  namespace :api do
    resources :users, only: [:index, :show] do
      member do
        post :activate
      end
      resources :posts, only: [:index]
    end
  end
end
