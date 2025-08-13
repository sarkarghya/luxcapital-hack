#!/bin/bash

# Install dependencies if needed
if [ ! -d "node_modules" ]; then
    echo "Installing dependencies..."
    npm install
fi

echo "Setting up secrets..."
echo "Please run the following commands to set your API keys:"
echo "wrangler secret put HEDRA_API_KEY"
echo "wrangler secret put ELEVENLABS_API_KEY"

echo ""
echo "Deploying worker..."
npx wrangler deploy

echo ""
echo "Worker deployed! The URL will be shown above."
echo "Add this URL as VITE_HEDRA_PROXY_BASE_URL in your frontend .env file"
