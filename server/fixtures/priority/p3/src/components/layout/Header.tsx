
import { Link } from 'react-router-dom';

const Header = () => {
  return (
    <header className="h-[var(--header-h,4.5rem)] border-b">
      <div className="container mx-auto h-full px-4 flex justify-between items-center">
        <Link to="/" className="text-xl font-bold">App Name</Link>
        <nav>
          <ul className="flex space-x-4">
            <li><Link to="/" className="hover:underline">Home</Link></li>
          </ul>
        </nav>
      </div>
    </header>
  );
};

export default Header;
                          