import './index.css';
import { createFrappeApp } from 'frappe-react-ui';
import { starterExtension } from './extension';

void createFrappeApp({
  extensions: [starterExtension],
});
