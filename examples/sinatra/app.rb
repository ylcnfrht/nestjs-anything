require 'sinatra'
require 'json'

set :host_authorization, { permitted_hosts: [] }

get '/health' do
  content_type :json
  { ok: true }.to_json
end

get '/users/:id' do
  halt 404, { error: 'not found' }.to_json unless params[:id] == '1'
  content_type :json
  { id: 1, name: 'Ada' }.to_json
end
