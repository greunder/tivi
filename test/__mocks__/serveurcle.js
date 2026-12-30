export const ServeurCle = {
  start: jest.fn(() => ''),
  reply: jest.fn(),
  stop: jest.fn(),
  addresses: jest.fn(() => '192.168.1.30'),
  status: jest.fn(() => '{}'),
};
